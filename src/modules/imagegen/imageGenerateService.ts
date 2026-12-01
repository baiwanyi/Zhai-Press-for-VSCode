/**
 * 按提示词出图服务：接收前端拼装好的提示词与比例，经图像通道路由出图，落到存储根的 images/{YYYYMM}。
 * 复用约定：通道入口复用 ./ai/imageProvider，作品级参数经 ./imageSettingsService，
 * 配额读写经 ../common/db/quotaRepository，路径拼接一律经 ../common/storagePath；
 * 落盘命名与目录由 @modules/media/mediaNaming 统一产出，元数据经注入的媒体写入器入库，本模块不直接读写 media.db；
 * 词条只传标识，原文由 ./prompt/tagService 按标识回查后经 @shared/utils/promptTag 归一化；
 * 提示词拼装、限额与增强要求统一取 ./prompt（改提示词先看其 index.ts 的导航表）；
 * 规则文本由 ./prompt/ruleService 按标识读盘，参考图由 ./referenceImageService 校验并读成多模态输入。
 * 关键约束：文件名不再承载语义（14 位时间戳 + 6 位随机段），出处（作品 / 角色 / 条目）与出图参数全部进媒体索引，
 * 名称快照由前端随请求带入——宿主不重复解析人物卡与条目文档；
 * 单一任务锁防重复扣费，取消走 abort：产物到手后再确认一次中断标记，已取消的请求不落盘、不记用量、不扣配额；
 * 在途请求记归属作用域与阶段，视图重建后由 generateImage/state 对账恢复，取消只作用于归属一致的那一次；
 * 成功回执在内存里留最后一轮，供接管态补做封面认领（回执本身不落库，历史以媒体索引为准）。
 */
import * as vscode from 'vscode'
import { composePrompt, mergePromptTags } from '@modules/ai/finalPrompt'
import { PromptEnhanceService } from '@modules/ai/promptEnhance'
import type { AiProvider } from '@modules/ai/provider'
import { getSelectedCodebuddyModel } from '@modules/ai/providers/codebuddyModels'
import type { UsageRecorder } from '@modules/ai/usageRecorder'
import { getZhaiConfig, resolveStorageRoot } from '@modules/common/config'
import { consumeToday, readUsedToday } from '@modules/common/db/quotaRepository'
import { logger } from '@modules/common/logger'
import { readText, readTextList } from '@modules/common/readInput'
import { buildStorageUri } from '@modules/common/storagePath'
import { nextMediaTarget, toMediaPath } from '@modules/media/mediaNaming'
import type { MediaRecord } from '@modules/media/mediaRepository'
import { writeMediaParameters } from '@modules/media/mediaSettingsStore'
import type {
    ImageGenerateCompleted,
    ImageGenerateKind,
    ImageGenerateProgress,
    ImageGenerateResult,
    ImageGenerateStage,
    ImageGenerateState,
} from '@shared/types/imageGenerate'
import { IMAGE_RATIO_SIZE } from '@shared/types/imageRatio'
import { DEFAULT_IMAGE_SETTINGS, type ImageSettings } from '@shared/types/imageSettings'
import { PORTRAIT_STYLES, type PortraitStyle } from '@shared/types/imageStyle'
import type { MediaParameters } from '@shared/types/mediaParameters'
import { MEDIA_DIR } from '@shared/types/mediaPath'
import type { PressLoreKind } from '@shared/types/press'
import { IMAGE_QUOTA_KEYS } from './constants'
import { readOptionalProjectDirPath } from './portraitService'
import {
    MAX_CONTEXT_LENGTH,
    MAX_CONTEXTS,
    MAX_PROMPT_LENGTH,
    MAX_PROMPT_TAGS,
    MAX_RULE_NAME,
    MAX_RULES,
    MAX_TAG_ID_LENGTH,
    STYLE_HINTS,
} from './prompt'
import type { ImageGenerator } from './ai/imageProvider'
import type { ImageSettingsService } from './imageSettingsService'
import type { PromptRuleService, PromptTagService } from './prompt'
import type { ReferenceImageService } from './referenceImageService'
import type Database from 'better-sqlite3'

/** 提示词长度上限来自 @modules/ai/finalPrompt，条数上限来自 ./prompt/limits，本文件不再自带数值 */
/** 参考图张数上限：与参考图服务的读取上限一致，超出部分丢弃 */
const MAX_REFERENCE_IMAGES = 3
/** 参考图路径长度上限：超长路径无法回查，直接截断后由服务跳过 */
const MAX_REFERENCE_PATH_LENGTH = 320
/** 归属标识：人物与资料条目共用同一规范，8 位数字 */
const NUMERIC_ID_PATTERN = /^\d{8}$/u
/** 名称快照长度上限：与媒体索引的短字段口径一致 */
const MAX_SHORT_TEXT = 64
/** 增强输出的 token 上限：图像描述比对话更短，压低上限避免模型扩写 */
const ENHANCE_MAX_TOKENS = 800

/** 出图入参：只保留落盘与通道需要的字段 */
interface NormalizedImageRequest {
    /** 作品目录：非作品文档下为 null，出处记为空、作用域记 general */
    dirPath: string | null
    /** 用户正文：不含词条文本，词条在出图前按标识回查后前置合并 */
    prompt: string
    /** 词条标识：{分类}::{分组}::{名称}，出图前由词库服务换取原文 */
    promptTags: string[]
    /** 上下文段：正文以外的背景信息，由前端按芯片顺序展开 */
    contexts: string[]
    /** 规则标识：上下文的一部分，正文由宿主读盘后并入 */
    ruleIds: string[]
    /** 参考图路径：选择流程登记过的本地图片，出图前读成多模态输入 */
    references: string[]
    kind: ImageGenerateKind
    characterId: string | null
    /** 角色名快照：由前端从人物卡带入，写入媒体索引供删除角色后继续展示 */
    characterName: string | null
    loreKind: PressLoreKind | null
    loreId: string | null
    /** 条目名快照：同上，避免出处只有一个裸标识 */
    loreName: string | null
    ratio: '1:1' | '3:4' | '4:3' | '16:9' | '9:16'
    style: PortraitStyle
    enhancedFrom: string | null
}

/** 入参收窄：目录、提示词、上下文、规则、类别、角色、比例与画风全部在这一层校验 */
function normalizeGenerateRequest(payload: unknown): NormalizedImageRequest {
    // 作品上下文可选：非作品文档（笔记、公众号、普通文件）下也能出图，出处记为空
    const dirPath = readOptionalProjectDirPath(payload)
    const value = payload as {
        prompt?: unknown
        promptTags?: unknown
        contexts?: unknown
        promptRules?: unknown
        referenceImages?: unknown
        kind?: unknown
        characterId?: unknown
        characterName?: unknown
        loreKind?: unknown
        loreId?: unknown
        loreName?: unknown
        ratio?: unknown
        style?: unknown
        enhancedFrom?: unknown
    }
    const prompt = readText(value.prompt, MAX_PROMPT_LENGTH)
    // 词条只收标识：原文由 PromptTagService 按标识回查，顺序即芯片顺序，
    // 正文排在词条之后作为补充描述；词条被删除时由词库服务跳过，不阻断出图。
    const promptTags = readTextList(value.promptTags, MAX_PROMPT_TAGS, MAX_TAG_ID_LENGTH)
    // 上下文由「添加上下文」菜单产生：设定段是前端展开的文本，规则只传标识（文件名主干），
    // 规则正文在出图前由 PromptRuleService 读盘并入
    const contexts = readTextList(value.contexts, MAX_CONTEXTS, MAX_CONTEXT_LENGTH)
    const ruleIds = readTextList(value.promptRules, MAX_RULES, MAX_RULE_NAME)
    // 参考图只收路径，是否可用由 ReferenceImageService 按登记表判断
    const references = readTextList(value.referenceImages, MAX_REFERENCE_IMAGES, MAX_REFERENCE_PATH_LENGTH)
    // 空请求判定不在此处：宿主侧的上下文清单是异步读取的，统一放到 generate 里判定
    const kind = value.kind
    if (kind !== 'portrait' && kind !== 'lore' && kind !== 'photo') {
        throw new Error('图片类别非法')
    }
    // 角色图与条目图依赖作品出处（角色卡与条目卡按 press_path 回查），无作品上下文时只能出普通图
    if (dirPath === null && kind !== 'photo') {
        throw new Error('非作品文档下只能生成普通图片')
    }
    const characterId = readText(value.characterId, 32)
    const loreId = readText(value.loreId, 32)
    const loreKindValue = value.loreKind
    const loreKind: PressLoreKind | null =
        loreKindValue === 'faction' || loreKindValue === 'place' || loreKindValue === 'item' ? loreKindValue : null
    if (kind === 'portrait') {
        if (!NUMERIC_ID_PATTERN.test(characterId)) {
            throw new Error('角色图缺少合法的角色标识')
        }
        if (loreId.length > 0 || loreKind !== null) {
            throw new Error('角色图不应携带条目归属')
        }
    } else if (kind === 'lore') {
        if (!NUMERIC_ID_PATTERN.test(loreId)) {
            throw new Error('条目图缺少合法的条目标识')
        }
        if (loreKind === null) {
            throw new Error('条目图缺少合法的条目分类')
        }
        if (characterId.length > 0) {
            throw new Error('条目图不应携带角色标识')
        }
    } else if (characterId.length > 0 || loreId.length > 0 || loreKind !== null) {
        throw new Error('普通图片不应携带归属标识')
    }
    const ratio = value.ratio
    if (ratio !== '1:1' && ratio !== '3:4' && ratio !== '4:3' && ratio !== '16:9' && ratio !== '9:16') {
        throw new Error('画面比例非法')
    }
    const style = PORTRAIT_STYLES.some((item) => item === value.style) ? (value.style as PortraitStyle) : 'auto'
    // 名称快照只作展示用途：长度按短字段收窄，缺失时写入 null，不影响出图
    const characterName = readText(value.characterName, MAX_SHORT_TEXT) || null
    const loreName = readText(value.loreName, MAX_SHORT_TEXT) || null
    return {
        dirPath,
        prompt,
        promptTags,
        contexts,
        ruleIds,
        references,
        kind,
        characterId: kind === 'portrait' ? characterId : null,
        characterName: kind === 'portrait' ? characterName : null,
        loreKind: kind === 'lore' ? loreKind : null,
        loreId: kind === 'lore' ? loreId : null,
        loreName: kind === 'lore' ? loreName : null,
        ratio,
        style,
        enhancedFrom: readText(value.enhancedFrom, MAX_PROMPT_LENGTH) || null,
    }
}

/** 出图入库回调：由装配处注入媒体索引写入器，避免出图模块直接依赖 media.db */
export type MediaRecorder = (record: MediaRecord) => void

export class ImageGenerateService {
    /**
     * 进行中的生成请求：一次只允许一个，避免连点重复扣费。
     * 除中断控制外还记作用域与阶段——视图重建后前端据此恢复进度与取消入口，取消时据此避免误杀别的作用域。
     */
    private activeRequest: {
        controller: AbortController
        /** 归属作用域：作品目录，null 为通用素材 */
        dirPath: string | null
        /** 已进入的出图阶段：尚未收到任何进度时为 null */
        stage: ImageGenerateStage | null
    } | null = null
    /**
     * 最近一次成功出图的回执：只在内存里留最后一轮。
     * 接管态（视图重建后接回来的生成）没有本地 Promise 回执，只能靠它补做封面认领与列表回填。
     */
    private lastResult: ImageGenerateCompleted | null = null
    /** 提示词增强：与对话共用同一服务实现，只是口径与记账模块不同 */
    private readonly promptEnhance: PromptEnhanceService

    public constructor(
        /** 库按需打开：装配期只登记取值方式，激活不付打开与建表的磁盘开销 */
        private readonly db: () => Database.Database,
        private readonly router: ImageGenerator,
        private readonly usageRecorder: UsageRecorder,
        provider: AiProvider,
        private readonly settings: ImageSettingsService,
        private readonly rules: PromptRuleService,
        private readonly tags: PromptTagService,
        private readonly referenceImages: ReferenceImageService,
        private readonly recordMedia: MediaRecorder,
        /**
         * 索引库里该 id 是否已被占用：落盘前补一次查重。
         * 只靠磁盘探测不到「文件已删、索引行仍在」的 id，复用后会继承旧行的出处。
         */
        private readonly isMediaIdTaken?: (id: string) => boolean,
        /**
         * 生图作用域的待发送上下文：由装配层注入对话服务的读取器，读出后清单即清空。
         * 约定：以回调注入，imagegen 不反向依赖 ai 模块的会话服务。
         */
        private readonly readContextTexts?: () => Promise<string[]>,
    ) {
        this.promptEnhance = new PromptEnhanceService(provider, usageRecorder)
    }

    /**
     * 按提示词生成一张图片并落盘。
     * @param toWebviewUri 把磁盘 Uri 转成 webview 可访问 URL 的转换器
     */
    public async generate(
        payload: unknown,
        toWebviewUri: (uri: vscode.Uri) => string,
        onProgress?: (progress: ImageGenerateProgress) => void,
    ): Promise<ImageGenerateResult> {
        if (this.activeRequest) {
            throw new Error('已有生成中的图片请求，请等待完成')
        }
        const request = normalizeGenerateRequest(payload)
        this.assertQuota()
        const controller = new AbortController()
        this.activeRequest = { controller, dirPath: request.dirPath, stage: null }
        const startedAt = Date.now()
        logger.info(
            `出图开始：${request.dirPath ?? '无作品上下文'}（${request.ratio}，${request.kind}，参考图 ${String(request.references.length)} 张）`,
        )
        try {
            const settings = await this.readSettings()
            // 生图作用域的待发送上下文：宿主解析成文本段，读取即清空（与对话「发送即清空」同口径）
            const hostContexts = this.readContextTexts === undefined ? [] : await this.readContextTexts()
            // 空请求判定放在读取之后：只挂上下文（无正文、词条、规则、参考图）同样可以出图
            if (
                request.prompt.length === 0 &&
                request.promptTags.length === 0 &&
                request.contexts.length === 0 &&
                hostContexts.length === 0 &&
                request.ruleIds.length === 0 &&
                request.references.length === 0
            ) {
                throw new Error('提示词不能为空')
            }
            // 词条原文按标识回查：词条已被删除时由词库服务跳过，出图不因单条缺失而失败
            const tagTexts = await this.tags.readForPrompt(request.promptTags)
            // 词条与正文的合并口径统一由 mergePromptTags 提供，与下面的 enhance 共用同一份实现
            const mergedPrompt = mergePromptTags(tagTexts, request.prompt)
            // 规则正文按标识读盘：文件已被删除的规则静默跳过，出图不因单条规则缺失而失败
            const ruleTexts = await this.rules.readForPrompt(request.ruleIds)
            // 参考图按登记表校验后读成多模态输入；单张失效时跳过，不阻断出图
            const references = await this.referenceImages.readForPrompt(request.references)
            const artifact = await this.router.generate({
                prompt: composePrompt({
                    prompt: mergedPrompt,
                    contexts: [...request.contexts, ...hostContexts],
                    rules: ruleTexts,
                    suffix: settings.promptSuffix,
                    negative: settings.negative,
                    styleHint: STYLE_HINTS[request.style],
                }),
                size: IMAGE_RATIO_SIZE[request.ratio],
                references,
                signal: controller.signal,
                // 进度是旁路：通道回调异常不得影响出图，故只做一次转发；
                // 同时留在在途快照里，视图重建后前端才能接着显示阶段文案
                onProgress: (progress: ImageGenerateProgress): void => {
                    if (this.activeRequest?.controller === controller) {
                        this.activeRequest.stage = progress.stage
                    }
                    onProgress?.(progress)
                },
            })
            // 产物到手后再确认一次取消：落盘、扣配额、写封面都是不可撤回的副作用，
            // 用户点过停止就不该发生，否则会出现「界面已复位、图却凭空多出来」的情况。
            // provider 内部通常已因 abort 抛错，这一条兜住「刚好在回包前后点停止」的竞态。
            if (controller.signal.aborted) {
                logger.info(`出图取消：产物已丢弃，耗时 ${Date.now() - startedAt}ms`)
                throw new Error('出图已取消')
            }
            this.usageRecorder.record({
                module: 'image',
                model: getSelectedCodebuddyModel(),
                usage: artifact.usage ?? null,
                meta: artifact.meta ?? null,
                prompt: mergedPrompt,
                startedAt: artifact.startedAt ?? startedAt,
            })
            const root = resolveStorageRoot()
            const projectName = request.dirPath === null ? null : (request.dirPath.split('/')[1] ?? request.dirPath)
            // 目录与文件名由同一次计算产出：跨秒或跨月时不会出现「目录 202610、文件名 202611」的错位
            const target = await nextMediaTarget(root, artifact.extension, new Date(), MEDIA_DIR, this.isMediaIdTaken)
            await vscode.workspace.fs.createDirectory(target.dirUri)
            const mediaPath = toMediaPath(target.monthDir, target.id, artifact.extension)
            await vscode.workspace.fs.writeFile(buildStorageUri(root, mediaPath.split('/')), artifact.bytes)
            const createdAt = new Date().toISOString()
            const ext = artifact.extension.replace(/^\./u, '').toLowerCase()
            // 生图参数随图片落同目录 settings.json：写失败只记日志，图片本身已生成，不因此回滚
            await this.writeParameters(root, mediaPath, {
                prompt: mergedPrompt,
                ratio: request.ratio,
                style: request.style,
                enhancedFrom: request.enhancedFrom,
            })
            // 索引写入与配额扣减都是「图片落盘之后的事后记账」：任一失败都不该把成品打回失败态，
            // 否则磁盘已有图、前端却提示失败，用户重发会多出一张，且这次出处的写入机会永久丢失
            try {
                this.recordMedia({
                    id: target.id,
                    path: mediaPath,
                    ext,
                    byteSize: artifact.bytes.byteLength,
                    month: target.month,
                    createdAt,
                    scope: request.dirPath === null ? 'general' : 'press',
                    origin: 'generate',
                    kind: request.kind,
                    pressPath: request.dirPath,
                    pressName: projectName,
                    characterId: request.characterId,
                    characterName: request.characterName,
                    loreKind: request.loreKind,
                    loreId: request.loreId,
                    loreName: request.loreName,
                })
            } catch (error) {
                // 失败后只能等重扫补录，而补录固定为「通用素材、无出处」，这条日志是唯一的追查线索
                logger.error(`媒体索引写入失败，图片已落盘但出处丢失：${mediaPath}`, error)
            }
            try {
                consumeToday(this.db(), IMAGE_QUOTA_KEYS)
            } catch (error) {
                logger.error(`图片配额扣减失败：${mediaPath}`, error)
            }
            logger.info(`出图完成：耗时 ${Date.now() - startedAt}ms，${artifact.bytes.byteLength} 字节`)
            const result: ImageGenerateResult = {
                image: {
                    id: target.id,
                    path: mediaPath,
                    url: toWebviewUri(buildStorageUri(root, mediaPath.split('/'))),
                    ext,
                    byteSize: artifact.bytes.byteLength,
                    month: target.month,
                    createdAt,
                    scope: request.dirPath === null ? 'general' : 'press',
                    origin: 'generate',
                    kind: request.kind,
                    pressPath: request.dirPath,
                    pressName: projectName,
                    characterId: request.characterId,
                    characterName: request.characterName,
                    loreKind: request.loreKind,
                    loreId: request.loreId,
                    loreName: request.loreName,
                    usageCount: 0,
                    missing: false,
                    prompt: mergedPrompt,
                    ratio: request.ratio,
                    style: request.style,
                    enhancedFrom: request.enhancedFrom,
                },
            }
            // 回执留在内存：视图重建后接管态没有本地 Promise，只能靠它补做封面认领与列表回填
            this.lastResult = { dirPath: request.dirPath, finishedAt: Date.now(), result }
            return result
        } catch (error) {
            logger.error(`出图失败：耗时 ${Date.now() - startedAt}ms`, error)
            throw error
        } finally {
            // 只放自己这一轮的锁：取消后立刻重发时，旧请求的 finally 不能把新请求的锁放掉
            if (this.activeRequest?.controller === controller) {
                this.activeRequest = null
            }
        }
    }

    /**
     * 取消进行中的生成：只取消归属与入参一致的那一次，避免切作品后把上一次的请求误杀。
     * @param dirPath 调用方所属作用域（作品目录，null 为通用素材）；缺省表示不校验归属
     */
    public abort(dirPath?: string | null): { aborted: boolean } {
        const active = this.activeRequest
        if (active === null) {
            return { aborted: false }
        }
        if (dirPath !== undefined && active.dirPath !== dirPath) {
            return { aborted: false }
        }
        active.controller.abort()
        return { aborted: true }
    }

    /**
     * 在途出图快照：视图重建（切分区 / 切作品）后由前端对账，恢复骨架、阶段文案与取消入口；
     * 同时带回最近一次成功出图的回执，供接管态收尾时补做封面认领与列表回填。
     * 关键约束：无在途请求时 stage 与 dirPath 一并给 null，前端不得据此编造进度；
     * lastResult 与在途态相互独立——切页期间就已完成的那张图也要能被认领。
     */
    public getGeneratingState(): ImageGenerateState {
        const active = this.activeRequest
        if (active === null) {
            return { generating: false, dirPath: null, stage: null, lastResult: this.lastResult }
        }
        return { generating: true, dirPath: active.dirPath, stage: active.stage, lastResult: this.lastResult }
    }

    /**
     * 增强提示词：用文本模型把用户输入改写成更具体的画面描述，不落盘、不计图片配额。
     * 复用约定：模型调用、超时与记账统一由 modules/ai/promptEnhance 的 PromptEnhanceService 承担，
     * 图像口径由该模块的 ENHANCE_SYSTEM_PROMPTS.image 提供；词条原文按标识读盘后经 mergePromptTags 与正文合并，
     * 与出图共用同一份合并口径，改写结果因此承接词条描述。
     * 关键约束：只接收输入框正文与词条标识，不读作品设定与规则——设定由前端在发送时另行拼装，避免模型复述设定原文；
     * 增强结果已含词条描述，前端需据此摘掉词条芯片，否则回填后发送会被二次合并；
     * 失败或超时向调用方抛出，由前端保留原文并提示，不静默替换用户输入。
     */
    public async enhance(payload: unknown): Promise<{ text: string }> {
        const record = payload as { text?: unknown; promptTags?: unknown } | null
        const source = readText(record?.text, MAX_PROMPT_LENGTH)
        // 词条只收标识：原文由词库服务回查，已被删除的词条跳过，不阻断改写
        const promptTags = readTextList(record?.promptTags, MAX_PROMPT_TAGS, MAX_TAG_ID_LENGTH)
        if (source.length === 0 && promptTags.length === 0) {
            throw new Error('请先输入提示词')
        }
        const tagTexts = await this.tags.readForPrompt(promptTags)
        const mergedPrompt = mergePromptTags(tagTexts, source)
        const startedAt = Date.now()
        const text = await this.promptEnhance.enhance({
            text: mergedPrompt,
            scene: 'image',
            maxTokens: ENHANCE_MAX_TOKENS,
            maxInputLength: MAX_PROMPT_LENGTH,
            maxOutputLength: MAX_PROMPT_LENGTH,
            module: 'image',
        })
        logger.info(`提示词增强完成：耗时 ${Date.now() - startedAt}ms`)
        return { text }
    }

    /** 写入生图参数：失败只记日志——图片已落盘，参数问题不应让整次出图报错 */
    private async writeParameters(root: vscode.Uri, mediaPath: string, params: MediaParameters): Promise<void> {
        try {
            await writeMediaParameters(root, mediaPath, params)
        } catch (error) {
            logger.error(`生图参数写入失败：${mediaPath}`, error)
        }
    }

    /** 读取全局出图参数：失败回落默认值，参数问题不应阻断出图 */
    private async readSettings(): Promise<ImageSettings> {
        try {
            const result = await this.settings.get()
            return result.settings
        } catch {
            logger.warn('出图参数读取失败，已回落默认值')
            return DEFAULT_IMAGE_SETTINGS
        }
    }

    /** 校验今日次数：限额为 0 或负数时视为不限制（与旧入口共用同一额度） */
    private assertQuota(): void {
        const limit = getZhaiConfig().imageDailyLimit
        if (limit <= 0) {
            return
        }
        const used = readUsedToday(this.db(), IMAGE_QUOTA_KEYS)
        if (used >= limit) {
            throw new Error(`今日图片生成次数已用完（${used} / ${limit}），可明日再试或调高 zhai.image.dailyLimit`)
        }
    }
}

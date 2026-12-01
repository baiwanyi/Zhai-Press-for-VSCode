/**
 * AI 对话 Webview 面板（宿主侧）：加载 React 构建产物，路由 ai/* 与 workflow/* 协议到对话服务与工作流路由，
 * 并把 naming/*、校对协议（proofread/*）与写作管理协议（pressAi/* 生成类、
 * press/workspace 与 press/open 作品类、press/extract/characters 人物卡提取、press/extract/outline 大纲提取）
 * 委托给各自路由。
 * 协议：请求-响应带 reqId（shared/types/messages）；流式增量经 stream 推送，reqId 与发起请求一致；
 * 上下文增删走 ai/context*；写入范围固定为当前文档（不再有范围切换协议），工具审批经 ai/permissionDecision 回包
 * （无常驻审批开关），写入状态走 ai/writeState，
 * 在途生成快照走 ai/streaming（视图重建后补齐缺失增量），state 广播以 channel 区分
 * ai（runtime / context / writeTarget）与 workflow（路由事实，含当前作品目录）。
 * 关键约束：上下文移除与写回只接受宿主生成的 id（不接受路径与范围入参），所有 Webview 入参逐字段收窄后再用；
 * 会话协议可带 projectDir 作用域（作品目录），缺省即通用对话，作用域只用于过滤查询、不参与路径拼接；
 * 场景判定统一由 WorkflowRouter 产出，取名协议只做前缀转发，本层不解析取名条件；
 * 作品协议只放行工作台需要的读取与打开，仪表盘的作品写操作不得经此入口触达。
 */
import { randomUUID } from 'node:crypto'
import * as vscode from 'vscode'
import { getZhaiConfig, resolvePromptRoot, resolveStorageRoot } from '@modules/common/config'
import { logger } from '@modules/common/logger'
import type { SecretsService } from '@modules/common/secrets'
import { toSafeSegments } from '@modules/common/storagePath'
import type { ToastService } from '@modules/common/toastService'
import { WEBVIEW_ALLOWED_COMMANDS } from '@modules/common/webviewCommands'
import { buildWebviewHtml } from '@modules/common/webviewHtml'
import type { AnnotationRoutes } from '@modules/editor/annotationRoutes'
import type { MediaRoutes } from '@modules/media/mediaRoutes'
import type { NamingRoutes } from '@modules/naming/namingRoutes'
import { readDocSections } from '@modules/press/docSections'
import type { PressRoutes } from '@modules/press/pressRoutes'
import type { ProofreadRoutes } from '@modules/proofread/proofreadRoutes'
import { PROOFREAD_DOCUMENT_METHODS } from '@modules/proofread/proofreadRoutes'
import type { StockRoutes } from '@modules/stock/stockRoutes'
import type { UploadRoutes } from '@modules/upload/uploadRoutes'
import type { WechatRoutes } from '@modules/wechat/wechatRoutes'
import { WECHAT_DOCUMENT_METHODS } from '@modules/wechat/wechatRoutes'
import type {
    AiContextAddInlineRequest,
    AiContextAddInlineResult,
    AiContextAddRequest,
    AiContextItemKind,
    AiContextQueryRequest,
    AiContextScope,
    AiContextSourceScope,
    AiModelChoices,
    AiPermissionDecision,
    AiReasoningEffort,
} from '@shared/types/aiChat'
import { AI_REASONING_EFFORT_LABELS, isAiReasoningEffort } from '@shared/types/aiChat'
import type { AiUsageQuery } from '@shared/types/aiUsage'
import { isAiUsageModule, isAiUsageRange } from '@shared/types/aiUsage'
import type { HostToWebviewMessage, StreamMessage, ToastPayload } from '@shared/types/messages'
import { isRequestMessage } from '@shared/types/messages'
import { PRESS_DOC_KEYS } from '@shared/types/press'
import type { PressDocKey, PressWorkspaceChangedState } from '@shared/types/press'
import type { WechatAccountAuthFailureEvent } from '@shared/types/wechat'
import { WECHAT_METHODS } from '@shared/types/wechatMethods'
import type {
    OpenWorkflowResult,
    ResetWorkflowResult,
    WorkflowContextState,
    WorkflowViewRequest,
} from '@shared/types/workflow'
import { isOpenWorkflowRequest } from '@shared/types/workflow'
import { focusChatSection } from './commands'
import { MAX_CONTEXT_CHARS } from './contextRefs'
import {
    getContextWindowOptions,
    getSelectedCodebuddyModel,
    getSelectedContextWindow,
    getSelectedEffort,
    listCodebuddyModels,
    setSelectedCodebuddyModel,
    setSelectedContextWindow,
    setSelectedEffort,
} from './providers/codebuddyModels'
import { CODEBUDDY_CREDITS_URLS } from './providers/codebuddySite'
import type { AiChatService } from './chatService'
import type { HostContextRef } from './contextRefs'
import type { ContextSourceAccount, ContextSourceService } from './contextSourceService'
import type { MentionService } from './mentionService'
import type { ReferenceService } from './referenceService'
import type { AiUsageService } from './usageService'
import type { WorkflowRouter } from './workflowRouter'

/** ai/send 标题提示的合法长度上限：超出视为异常入参，直接忽略 */
const MAX_TITLE_HINT_LENGTH = 32
/** ai/draft 草稿长度上限：输入框正文远小于此值，超出截断避免异常载荷占用内存 */
const MAX_DRAFT_LENGTH = 20_000
/** 模型 id 长度上限：CLI 模型 id 远短于此值，超出视为异常载荷 */
const MAX_MODEL_ID_LENGTH = 64
/** 上下文档位上限：模型窗口最大为百万级，超出视为异常载荷 */
const MAX_CONTEXT_WINDOW_TOKENS = 10_000_000
/** 会话作用域长度上限：作品目录形如 press/{作品名}、笔记形如 notes/{笔记名}.md，超出视为异常载荷 */
const MAX_SCOPE_LENGTH = 160

/**
 * 写作管理工作台可用的作品协议：读取、作品卷章清单、打开、人物卡与大纲提取、文档回写与作品快照，
 * 与仪表盘的作品写操作（press/create、press/delete* 等）分开登记。
 * 两种提取都只读已落盘的 Materials 素材（缺失时先补跑本地抽取），不修改正文、人物文档与大纲文档；
 * 四个快照方法只在 Snapshots 目录下读写，恢复时按四份文档整版或指定覆盖。
 * 关键约束：新增 press/* 路由必须同步登记本白名单，否则请求在分发层即被拒绝。
 */
const PRESS_WORKSPACE_METHODS: ReadonlySet<string> = new Set([
    'press/workspace',
    'press/detail',
    'press/open',
    'press/openDoc',
    'press/extract/characters',
    'press/extract/outline',
    'press/extract/setting',
    'press/outline/facts',
    'press/apply',
    'press/snapshot/list',
    'press/snapshot/create',
    'press/snapshot/restore',
    'press/snapshot/delete',
    'press/snapshot/chapter/list',
    'press/snapshot/chapter/versions',
    'press/snapshot/chapter/capture',
    'press/snapshot/chapter/restore',
    'press/snapshot/chapter/delete',
    // 单文件快照：笔记、公众号文章与散落 md 共用，走同一条写作管理通道
    'press/snapshot/doc/list',
    'press/snapshot/doc/capture',
    'press/snapshot/doc/restore',
    'press/snapshot/doc/delete',
])

/** 会切换活跃编辑器的作品协议：打开即切文档，需要立即同步工作流事实，菜单才不会滞后 */
const PRESS_DOCUMENT_METHODS: ReadonlySet<string> = new Set(['press/openDoc'])

/** 工作流面板依赖：按用途命名，避免 16 个位置参数错位 */
export interface AiChatViewProviderDeps {
    extensionUri: vscode.Uri
    chat: AiChatService
    usage: AiUsageService
    mention: MentionService
    reference: ReferenceService
    /** 上下文来源：菜单的来源列举、分页查询与批量添加 */
    contextSources: ContextSourceService
    workflowRouter: WorkflowRouter
    naming: NamingRoutes
    press: PressRoutes
    media: MediaRoutes
    proofread: ProofreadRoutes
    secrets: SecretsService
    state: vscode.Memento
    toast: ToastService
    /** 公众号运营分区协议：与仪表盘共用同一份路由实例，数据源因此只有一套 */
    wechat: WechatRoutes
    /** 在线图库协议：搜索、已下载列表与插入都落在工作流面板 */
    stock: StockRoutes
    /** 上传协议：选择 / 拖拽 / 粘贴统一落存储根的 uploads 目录 */
    upload: UploadRoutes
    /** 标注协议：工作流「标注」总览页的列表、统计、跳转与删除 */
    annotation: AnnotationRoutes
}

export class AiChatViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
    public static readonly viewId = 'zhai.workflow'

    /** 已解析的视图实例，用于推送流式增量与运行时变更 */
    private readonly views = new Set<vscode.WebviewView>()
    private readonly disposables: vscode.Disposable[] = []
    /** 模型清单预热是否已发起：视图解析与「切到 md」两处都会触发，靠它保证只拉起一次 CLI */
    private modelsWarmupStarted = false

    private readonly extensionUri: vscode.Uri
    private readonly service: AiChatService
    private readonly usageService: AiUsageService
    private readonly mention: MentionService
    private readonly reference: ReferenceService
    private readonly contextSources: ContextSourceService
    private readonly workflowRouter: WorkflowRouter
    private readonly naming: NamingRoutes
    private readonly press: PressRoutes
    private readonly media: MediaRoutes
    private readonly proofread: ProofreadRoutes
    private readonly secrets: SecretsService
    private readonly state: vscode.Memento
    private readonly toast: ToastService
    private readonly wechat: WechatRoutes
    private readonly stock: StockRoutes
    private readonly upload: UploadRoutes
    private readonly annotation: AnnotationRoutes

    public constructor(deps: AiChatViewProviderDeps) {
        this.extensionUri = deps.extensionUri
        this.service = deps.chat
        this.usageService = deps.usage
        this.mention = deps.mention
        this.reference = deps.reference
        this.contextSources = deps.contextSources
        this.workflowRouter = deps.workflowRouter
        this.naming = deps.naming
        this.press = deps.press
        this.media = deps.media
        this.proofread = deps.proofread
        this.secrets = deps.secrets
        this.state = deps.state
        this.toast = deps.toast
        this.wechat = deps.wechat
        this.stock = deps.stock
        this.upload = deps.upload
        this.annotation = deps.annotation
        this.disposables.push(
            this.service.onStream((message) => this.broadcast(message)),
            this.service.onRuntimeChanged(() => this.broadcastRuntimeChanged()),
            this.service.onContextChanged(() => this.broadcastContextChanged()),
            this.service.onWriteStateChanged(() => this.broadcastWriteStateChanged()),
            this.workflowRouter.onChanged((context) => {
                this.broadcastWorkflowChanged(context)
                // 面板可能在非 md 文档下就打开了，那一次预热会被跳过：切到 md 的这次广播就是补齐时机
                if (context.isMarkdown) {
                    this.warmupModels()
                }
            }),
            this.workflowRouter.onViewRequested((request) => this.broadcastWorkflowView(request)),
            this.toast.onToast((payload) => this.broadcastToast(payload)),
        )
    }

    public resolveWebviewView(webviewView: vscode.WebviewView): void {
        // 存储根加入资源白名单：角色设定图落盘后需要经 asWebviewUri 供 img 加载
        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview'),
                resolveStorageRoot(),
                // 提示词预览图可能落在词库目录设置指定的位置，须在此放行，否则 asWebviewUri 出的地址会被拒
                resolvePromptRoot(),
                // 兜底仓库内的词库目录：视图可能在配置就绪前创建，此时 resolvePromptRoot 取到默认值，
                // 而随后的资源请求按真实配置求值，两者对不上会让预览图一律 401；扩展目录内的这份词库无秘密
                vscode.Uri.joinPath(this.extensionUri, 'resources', 'prompt'),
            ],
        }
        void this.renderHtml(webviewView)
        // 模型清单随面板打开才拉取，且只在 md 文档下拉：非 md 时面板只剩空白页，模型菜单用不到，
        // 预热会平白替用户拉起一次 CLI 子进程（数秒）
        if (this.workflowRouter.getContext().isMarkdown) {
            this.warmupModels()
        }
        webviewView.webview.onDidReceiveMessage(
            (message: unknown) => void this.handleMessage(webviewView, message),
            this,
        )
        this.views.add(webviewView)
        this.toast.attach()
        webviewView.onDidDispose(() => {
            this.views.delete(webviewView)
            this.toast.detach()
        }, this)
    }

    public dispose(): void {
        for (const disposable of this.disposables) {
            disposable.dispose()
        }
        this.views.clear()
    }

    /**
     * 预热模型清单：只在「面板已解析且当前是 md 文档」时触发，与扩展激活刻意分开。
     * 关键约束：拉取要起 CLI 子进程（数秒）且要求已登录，失败一律降级为空列表，不影响面板首屏；
     * 幂等：视图解析与路由事实变化都会调用，modelsWarmupStarted 保证只拉起一次子进程；
     * 失败不自动重试（未登录时反复拉只会反复起子进程），由菜单展开时的 listModels 现拉兜底；
     * 清单到位后广播运行时变更 —— 面板初始化时可能还没拿到清单，模型名会短暂为空，补齐靠这一次广播。
     */
    private warmupModels(): void {
        if (this.modelsWarmupStarted) {
            return
        }
        this.modelsWarmupStarted = true
        void listCodebuddyModels(this.secrets)
            .then((models) => {
                if (models.length === 0) {
                    logger.info('CodeBuddy 可用模型：未获取到（可能未登录）')
                    return
                }
                logger.info(
                    `CodeBuddy 可用模型：${models
                        .map((item) => `${item.modelId}(${String(item.contextWindowTokens)})`)
                        .join(', ')}`,
                )
                this.service.notifyRuntimeChanged()
            })
            .catch((error: unknown) => logger.warn(`CodeBuddy 模型清单拉取失败：${String(error)}`))
    }

    private async renderHtml(webviewView: vscode.WebviewView): Promise<void> {
        try {
            webviewView.webview.html = await buildWebviewHtml(
                webviewView.webview,
                this.extensionUri,
                'workflow/index.html',
            )
        } catch (error) {
            webviewView.webview.html = `<html><body><h3>宅写作</h3><p>Webview 资源缺失，请先执行 pnpm run compile（${String(error)}）</p></body></html>`
            logger.error('Webview 资源加载失败', error)
        }
    }

    private async handleMessage(view: vscode.WebviewView, message: unknown): Promise<void> {
        if (!isRequestMessage(message)) {
            logger.warn(`Webview 收到非协议消息，已忽略：${JSON.stringify(message).slice(0, 100)}`)
            return
        }
        const { reqId, method, payload } = message
        try {
            const result = await this.invoke(method, payload, reqId, view)
            this.post(view, { type: 'response', reqId, ok: true, payload: result })
        } catch (error) {
            const text = error instanceof Error ? error.message : String(error)
            logger.error(`Webview 请求处理失败：${method}`, error)
            this.post(view, { type: 'response', reqId, ok: false, error: { code: method, message: text } })
        }
    }

    /**
     * 把无文件来源的大纲快照（卷纲或章纲）加入对话上下文并切到对话分区。
     * 关键约束：标签与正文逐字段收窄，scope 与 uri 只作会话键和去重键、不参与路径拼接；
     * 重复或达上限时不切分区，由前端按错误提示就地处理。
     */
    private async addInlineContext(payload: unknown): Promise<AiContextAddInlineResult> {
        const request = readInlineContextPayload(payload)
        const ref: HostContextRef = {
            id: randomUUID(),
            kind: request.kind ?? 'volumeOutline',
            label: request.label,
            displayPath: request.label,
            startLine: null,
            endLine: null,
            charCount: request.text.length,
            isTruncated: false,
            uri: request.uri,
            inlineText: request.text,
        }
        this.service.useScope(request.scope ?? null)
        const result = this.service.addContexts([ref], 'chat')
        if (result.added.length === 0) {
            throw new Error(result.duplicated > 0 ? '该大纲已在对话上下文中' : '上下文已达上限，请先移除部分引用')
        }
        await focusChatSection(this.workflowRouter)
        return { added: true, label: ref.label }
    }

    /** 读取公众号账号快照：目录段就是 AppID，展示名取账号名 */
    private async readContextAccounts(): Promise<ContextSourceAccount[]> {
        const raw = await this.wechat.handle(WECHAT_METHODS.accounts, {})
        return readAccountSnapshot(raw)
    }

    private async invoke(method: string, payload: unknown, reqId: string, view: vscode.WebviewView): Promise<unknown> {
        switch (method) {
            case 'ai/session': {
                return this.service.getOrCreateSession(readScopePayload(payload, 'ai/session'))
            }
            case 'ai/streaming': {
                // 在途生成快照：视图重建后补齐离开期间缺失的正文与思维链，无入参、无在途请求时返回 null
                return this.service.getInFlightSnapshot()
            }
            case 'ai/newSession': {
                return this.service.createSession(readScopePayload(payload, 'ai/newSession'))
            }
            case 'ai/sessions': {
                const { projectDir, isAll } = readSessionsPayload(payload)
                return this.service.listSessions(projectDir, isAll)
            }
            case 'ai/session/move': {
                const request = readMoveSessionPayload(payload, 'ai/session/move')
                return { moved: this.service.moveSession(request.conversationId, request.projectDir) }
            }
            case 'ai/switchSession': {
                return this.service.switchSession(readConversationIdPayload(payload, 'ai/switchSession'))
            }
            case 'ai/deleteSession': {
                return { deleted: this.service.deleteSession(readConversationIdPayload(payload, 'ai/deleteSession')) }
            }
            case 'ai/runtime': {
                return this.service.getRuntimeInfo()
            }
            case 'ai/usage': {
                return this.usageService.list(readUsageQueryPayload(payload))
            }
            case 'ai/usage/prompt': {
                return this.usageService.readPrompt(readUsagePromptPayload(payload))
            }
            case 'ai/mention/search': {
                return { candidates: this.mention.search(readKeywordPayload(payload, 'ai/mention/search')) }
            }
            case 'ai/reference/search': {
                return { entries: await this.reference.search(readKeywordPayload(payload, 'ai/reference/search')) }
            }
            case 'ai/reference/add': {
                const target = readReferencePayload(payload)
                return this.reference.add(target.file, target.startLine, readContextScope(payload))
            }
            case 'ai/reference/openDir': {
                return this.reference.openDir()
            }
            case 'ai/mention/add': {
                const target = readMentionPathPayload(payload)
                return this.mention.add(target.path, target.startLine, target.endLine, readContextScope(payload))
            }
            case 'ai/models': {
                return this.listModels()
            }
            case 'ai/selectModel': {
                return this.selectModel(payload)
            }
            case 'ai/selectContextWindow': {
                return this.selectContextWindow(payload)
            }
            case 'ai/selectEffort': {
                return this.selectEffort(payload)
            }
            case 'workflow/state': {
                return this.workflowRouter.getContext()
            }
            case 'workflow/open': {
                return this.openWorkflow(payload)
            }
            case 'workflow/reset': {
                return this.resetWorkflow()
            }
            case 'ai/writeState': {
                return this.service.getWriteState()
            }
            case 'ai/permissionDecision': {
                const { id, decision } = readPermissionDecisionPayload(payload)
                return { resolved: this.service.resolvePermission(id, decision) }
            }
            case 'ai/send': {
                const { conversationId, content, titleHint, ruleNames, referenceImages } = readSendPayload(payload)
                return this.service.send(reqId, conversationId, content, titleHint, ruleNames, referenceImages)
            }
            case 'ai/draft': {
                const { conversationId, input, ruleNames } = readDraftPayload(payload)
                this.service.setDraft(conversationId, { input, ruleNames })
                return {}
            }
            case 'ai/enhancePrompt': {
                return this.service.enhancePrompt(payload)
            }
            case 'ai/context/sources': {
                const scope = readContextSourceScope(payload)
                const accounts = scope === 'account' ? await this.readContextAccounts() : []
                return { sources: this.contextSources.listSources(scope, accounts) }
            }
            case 'ai/context/query': {
                const request = readContextQueryPayload(payload)
                const accounts = request.kind === 'article' ? await this.readContextAccounts() : []
                return this.contextSources.query(request, accounts)
            }
            case 'ai/context/sections': {
                const { dirPath, doc } = readDocSectionsPayload(payload)
                return { sections: await readDocSections(dirPath, doc) }
            }
            case 'ai/context/add': {
                return this.contextSources.addContexts(readContextAddPayload(payload).items, readContextScope(payload))
            }
            case 'ai/context/addInline': {
                return this.addInlineContext(payload)
            }
            case 'ai/context': {
                return this.service.getContexts(undefined, readContextScope(payload))
            }
            case 'ai/context/remove': {
                return this.service.removeContext(readContextIdPayload(payload), readContextScope(payload))
            }
            case 'ai/context/clear': {
                this.service.clearContexts(readContextScope(payload))
                return []
            }
            case 'ai/abort': {
                return { aborted: this.service.abort() }
            }
            case 'host/command': {
                const command = typeof payload === 'string' ? payload : ''
                if (!WEBVIEW_ALLOWED_COMMANDS.has(command)) {
                    throw new Error(`未授权的宿主命令：${command}`)
                }
                void vscode.commands.executeCommand(command)
                return { executed: true }
            }
            case 'host/openExternal': {
                return this.openCreditsPage(payload)
            }
            default:
                if (method.startsWith('proofread/')) {
                    const result = await this.proofread.handle(method, payload, (completed, total) =>
                        this.post(view, {
                            type: 'state',
                            channel: 'proofread',
                            payload: { kind: 'progress', batch: completed, total },
                        }),
                    )
                    // 定位命中与打开词库都会切换活跃编辑器：立即同步归属，菜单才能跟随当前文档
                    if (PROOFREAD_DOCUMENT_METHODS.has(method)) {
                        this.workflowRouter.syncFromEditor()
                    }
                    return result
                }
                if (method.startsWith('naming/')) {
                    return this.naming.handle(method, payload)
                }
                // 标注总览：跨文档查询与跳转，与编辑区的 editor/annotation/* 是两套入口、同一份库
                if (method.startsWith('annotation/')) {
                    return this.annotation.handle(method, payload)
                }
                if (method.startsWith('media/')) {
                    return this.media.handle(method, payload, (uri) => view.webview.asWebviewUri(uri).toString())
                }
                // 在线图库与媒体库同为「往当前文档插图」的入口，共用同一份 URL 转换方式
                if (method.startsWith('stock/')) {
                    return this.stock.handle(method, payload, (uri) => view.webview.asWebviewUri(uri).toString())
                }
                // 上传独立于媒体库：落 uploads 目录，不写索引，回执同样需要缩略图 URL
                if (method.startsWith('upload/')) {
                    return this.upload.handle(method, payload, (uri) => view.webview.asWebviewUri(uri).toString())
                }
                // 公众号运营分区与应用内仪表盘共用同一份路由：两个面板各自发起请求，数据源只有一套
                if (method.startsWith('wechat/')) {
                    // 推送阶段经 state 通道回投给本面板，与仪表盘同一份载荷结构
                    const result = await this.wechat.handle(method, payload, (progress) => {
                        this.post(view, { type: 'state', channel: 'wechat', payload: progress })
                    })
                    // 打开 / 新建即打开 / 导入即打开正文都会切换活跃编辑器：立即同步路由事实
                    if (WECHAT_DOCUMENT_METHODS.has(method)) {
                        this.workflowRouter.syncFromEditor()
                    }
                    return result
                }
                if (method.startsWith('pressAi/') || PRESS_WORKSPACE_METHODS.has(method)) {
                    const result = await this.press.handle(
                        method,
                        payload,
                        (uri) => view.webview.asWebviewUri(uri).toString(),
                        (progress) => this.post(view, { type: 'state', channel: 'press-semantic', payload: progress }),
                        // 出图阶段单独走 imagegen 通道：与语义归纳的载荷结构不同，前端按通道区分
                        (progress) => this.post(view, { type: 'state', channel: 'imagegen', payload: progress }),
                    )
                    // 打开作品文档会把活跃编辑器切到作品内：立即同步归属，菜单才与当前文档一致
                    if (PRESS_DOCUMENT_METHODS.has(method)) {
                        this.workflowRouter.syncFromEditor()
                    }
                    return result
                }
                throw new Error(`未知的协议方法：${method}`)
        }
    }

    /**
     * 打开积分余额页：余额构成（套餐赠送、平台奖励）只在 CodeBuddy 网页端可见，CLI 与本地记录都不含余额，
     * 因此这里只做按站点跳转。关键约束：目标由宿主按当前站点的固定表解析，前端只能传固定标识，
     * 不接受任意 URL，避免 Webview 借本协议打开不可信地址。
     */
    private async openCreditsPage(payload: unknown): Promise<{ opened: boolean }> {
        if (payload !== 'credits') {
            throw new Error('host/openExternal 参数不正确')
        }
        const site = getZhaiConfig().aiCodebuddySite
        return { opened: await vscode.env.openExternal(vscode.Uri.parse(CODEBUDDY_CREDITS_URLS[site])) }
    }

    /** 模型清单与当前选择：md 文档下面板打开时已后台预热，缓存为空（未登录、非 md 或预热未完成）时此处现拉一次 */
    private async listModels(): Promise<AiModelChoices> {
        const models = await listCodebuddyModels(this.secrets)
        return {
            current: getSelectedCodebuddyModel(),
            contextWindow: getSelectedContextWindow(),
            reasoningEffort: getSelectedEffort(),
            options: models,
        }
    }

    /**
     * 选择推理强度：null 表示跟随模型默认。
     * 关键约束：只接受白名单取值，非法值直接拒绝且不写 globalState，避免脏值下发给 SDK。
     */
    private async selectEffort(payload: unknown): Promise<{ effort: AiReasoningEffort | null; changed: boolean }> {
        const effort = readEffortPayload(payload)
        const previous = getSelectedEffort()
        await setSelectedEffort(this.state, effort)
        this.service.notifyRuntimeChanged()
        logger.info(`CodeBuddy 推理强度已设为 ${effort === null ? '模型默认' : AI_REASONING_EFFORT_LABELS[effort]}`)
        return { effort, changed: previous !== effort }
    }

    /**
     * 选择上下文档位：0 表示跟随模型默认，其余必须是当前模型的可选档位。
     * 关键约束：档位由宿主按清单裁决 —— CLI 的 set_config 只校验正整数、不校验档位，
     * 不支持的档位会被下游静默忽略，故此处先行拒绝，不写 globalState。
     */
    private async selectContextWindow(payload: unknown): Promise<{ contextWindow: number; changed: boolean }> {
        const tokens = readContextWindowPayload(payload)
        if (tokens > 0 && !getContextWindowOptions(getSelectedCodebuddyModel()).includes(tokens)) {
            throw new Error('该上下文档位不在当前模型的可选范围内，请先在模型菜单中确认可选档位')
        }
        const previous = getSelectedContextWindow()
        await setSelectedContextWindow(this.state, tokens)
        this.service.notifyRuntimeChanged()
        logger.info(`CodeBuddy 上下文档位已设为 ${tokens > 0 ? String(tokens) : '模型默认'}`)
        return { contextWindow: tokens, changed: previous !== tokens }
    }

    /**
     * 选择模型：手动输入走宿主输入框（webview 无原生输入框），选完写 globalState 并广播运行时变更。
     * 关键约束：只接受 modelId 字符串与 manual 标记，写入前截断长度，避免异常载荷进入 globalState。
     */
    private async selectModel(payload: unknown): Promise<{ modelId: string; changed: boolean }> {
        const selection = readModelSelectionPayload(payload)
        let modelId = selection.modelId
        if (selection.manual) {
            const input = await vscode.window.showInputBox({
                title: '输入 CodeBuddy 模型 id',
                prompt: '填写账号可用的模型 id，留空表示交给 CLI 默认',
                placeHolder: '例如 deepseek-v4.1-flash',
                ignoreFocusOut: true,
            })
            if (input === undefined) {
                return { modelId: getSelectedCodebuddyModel(), changed: false }
            }
            modelId = input.trim().slice(0, MAX_MODEL_ID_LENGTH)
        }
        await setSelectedCodebuddyModel(this.state, modelId)
        this.service.notifyRuntimeChanged()
        logger.info(`CodeBuddy 模型已设为 ${modelId.length > 0 ? modelId : '默认'}`)
        return { modelId, changed: true }
    }

    /** 流式增量广播到全部已打开视图 */
    private broadcast(message: StreamMessage): void {
        for (const view of this.views) {
            void view.webview.postMessage(message)
        }
    }

    /** 通知前端重新拉取运行时信息（密钥增删后） */
    private broadcastRuntimeChanged(): void {
        for (const view of this.views) {
            this.post(view, { type: 'state', channel: 'ai', payload: { kind: 'runtime' } })
        }
    }

    /** 通知前端重新拉取待发送上下文（编辑器右键添加或面板移除后） */
    private broadcastContextChanged(): void {
        for (const view of this.views) {
            this.post(view, { type: 'state', channel: 'ai', payload: { kind: 'context' } })
        }
    }

    /** 通知前端重新拉取写入状态（目标文档变化、生成完成或工具写入成功后） */
    private broadcastWriteStateChanged(): void {
        for (const view of this.views) {
            this.post(view, { type: 'state', channel: 'ai', payload: { kind: 'writeTarget' } })
        }
    }

    /** 广播操作反馈：前端用 sonner 统一呈现，替代面板内的内联错误文本 */
    private broadcastToast(payload: ToastPayload): void {
        for (const view of this.views) {
            this.post(view, { type: 'state', channel: 'toast', payload })
        }
    }

    /**
     * 广播路由事实（场景切换或模块选定变更）：面板据此重新解析并换页。
     * 关键约束：载荷必须直接用路由层给出的事实，不能回查 getContext() 重新推导——
     * 重新推导依赖 activeTextEditor，显式打开作品时编辑器若尚未切到作品文档，
     * 会把刚下发的作品事实覆盖回笔记事实，面板菜单就不随文档切换。
     */
    private broadcastWorkflowChanged(context: WorkflowContextState): void {
        if (this.views.size === 0) {
            return
        }
        for (const view of this.views) {
            this.post(view, { type: 'state', channel: 'workflow', payload: context })
        }
    }

    /**
     * 广播页内视图请求：宿主发起的跳转（如「添加到宅对话」后切到对话分区）。
     * 与路由事实同走 workflow 通道，但载荷形状不同，前端按 kind 分流，不会污染路由状态。
     */
    private broadcastWorkflowView(request: WorkflowViewRequest): void {
        for (const view of this.views) {
            this.post(view, { type: 'state', channel: 'workflow', payload: request })
        }
    }

    /** 选定模块：侧边导航与仪表盘入口共用同一状态，结果由广播下发，本层不判定场景 */
    private openWorkflow(payload: unknown): OpenWorkflowResult {
        if (!isOpenWorkflowRequest(payload)) {
            throw new Error('workflow/open 参数非法：module 须为模块键，section 须为小写字母数字与连字符')
        }
        this.workflowRouter.selectModule(payload.module)
        if (payload.section !== undefined) {
            this.workflowRouter.requestView(payload.section)
        }
        return { opened: true }
    }

    /** 清除模块选定：面板回到写作管理页的对话分区 */
    private resetWorkflow(): ResetWorkflowResult {
        this.workflowRouter.clearModule()
        return { cleared: true }
    }

    private post(view: vscode.WebviewView, message: HostToWebviewMessage): void {
        void view.webview.postMessage(message)
    }

    /**
     * 广播公众号账号状态：与仪表盘同一份载荷，供运营分区提示鉴权失效。
     * 关键约束：对所有已打开视图下发——用户可能同时开着工作流与仪表盘；
     * 未挂载时不排队，状态已落库，下次进入页面自然读到最新值。
     */
    public broadcastWechatState(payload: WechatAccountAuthFailureEvent): void {
        for (const view of this.views) {
            this.post(view, { type: 'state', channel: 'wechat', payload })
        }
    }

    /**
     * 广播作品结构变更：仪表盘在增删改卷章后调用，工作流面板据此重读当前作品。
     * 关键约束：载荷只带作品目录，工作区自行判断是否与自己打开的目录一致；
     * 未挂载时不排队——工作区下次进入会整份重读，不会漏掉这次变更。
     */
    public broadcastPressWorkspaceChanged(dirPath: string): void {
        const payload: PressWorkspaceChangedState = { dirPath }
        for (const view of this.views) {
            this.post(view, { type: 'state', channel: 'press-workspace', payload })
        }
    }
}

/**
 * 校验会话作用域入参（可选）：缺省或空串表示通用对话。
 * 作用域既可能是作品目录（press/{作品名}），也可能是单篇笔记的文档路径（notes/{笔记名}.md）。
 * 关键约束：只作查询过滤条件，仍按路径片段规则拒绝上跳、盘符与反斜杠，长度超限视为异常载荷。
 */
function readScopePayload(payload: unknown, method: string): string | null {
    if (payload === undefined || payload === null) {
        return null
    }
    if (typeof payload !== 'object') {
        throw new Error(`${method} 参数类型不正确`)
    }
    const raw = (payload as { projectDir?: unknown }).projectDir
    if (raw === undefined || raw === null) {
        return null
    }
    if (typeof raw !== 'string') {
        throw new Error(`${method} 参数类型不正确`)
    }
    const value = raw.trim()
    if (value.length === 0) {
        return null
    }
    if (value.length > MAX_SCOPE_LENGTH) {
        throw new Error(`${method} 作用域过长`)
    }
    return toSafeSegments(value, '对话作用域').join('/')
}

/**
 * 校验历史列表入参：projectDir 可选（缺省即通用对话），all 只认布尔 true。
 * 关键约束：all 为 true 时忽略作用域，但仍先走一遍作用域校验 —— 非法值不能因为「反正不用」而放行。
 */
function readSessionsPayload(payload: unknown): { projectDir: string | null; isAll: boolean } {
    const projectDir = readScopePayload(payload, 'ai/sessions')
    const isAll = typeof payload === 'object' && payload !== null && (payload as { all?: unknown }).all === true
    return { projectDir, isAll }
}

/**
 * 校验会话改归属入参：会话 id 必填，projectDir 允许 null（归入通用对话）。
 * 关键约束：两个字段都走与查询同一套收窄，避免迁移接口成为绕过路径校验的入口。
 */
function readMoveSessionPayload(
    payload: unknown,
    method: string,
): { conversationId: string; projectDir: string | null } {
    return {
        conversationId: readConversationIdPayload(payload, method),
        projectDir: readScopePayload(payload, method),
    }
}

/** 校验会话 id 入参：Webview 侧数据不可信，仅接受非空字符串 */
function readConversationIdPayload(payload: unknown, method: string): string {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error(`${method} 缺少参数`)
    }
    const value = payload as { conversationId?: unknown }
    if (typeof value.conversationId !== 'string' || value.conversationId.length === 0) {
        throw new Error(`${method} 参数类型不正确`)
    }
    return value.conversationId
}

/**
 * 收窄待发送上下文的作用域：缺省按对话处理，非法值直接拒绝。
 * 关键约束：生图面板与对话各持一份清单，前端必须显式声明 scope 才不会互相污染。
 */
function readContextScope(payload: unknown): AiContextScope {
    const raw = typeof payload === 'object' && payload !== null ? (payload as { scope?: unknown }).scope : undefined
    if (raw === undefined) {
        return 'chat'
    }
    if (raw !== 'chat' && raw !== 'image') {
        throw new Error('上下文作用域非法：scope 须为 chat 或 image')
    }
    return raw
}

/** 校验 ai/context/remove 入参：只接受宿主生成的引用 id，不接受路径（防越权读取任意文件） */
function readContextIdPayload(payload: unknown): string {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/context/remove 缺少参数')
    }
    const value = payload as { id?: unknown }
    if (typeof value.id !== 'string' || value.id.length === 0) {
        throw new Error('ai/context/remove 参数类型不正确')
    }
    return value.id
}

/**
 * 校验 ai/send 入参：Webview 侧数据不可信，逐字段收窄后再落库。
 * 关键约束：写作范围固定为当前文档，协议不接受范围或审批档位入参；
 * titleHint 为展示用短标题（命令名称），仅用于会话命名，超长或空值一律忽略。
 */
function readSendPayload(payload: unknown): {
    conversationId: string
    content: string
    titleHint: string | null
    ruleNames: string[]
    referenceImages: string[]
} {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/send 缺少参数')
    }
    const value = payload as {
        conversationId?: unknown
        content?: unknown
        titleHint?: unknown
        ruleNames?: unknown
        referenceImages?: unknown
    }
    if (typeof value.conversationId !== 'string' || typeof value.content !== 'string') {
        throw new Error('ai/send 参数类型不正确')
    }
    const titleHint = typeof value.titleHint === 'string' ? value.titleHint.trim() : ''
    return {
        conversationId: value.conversationId,
        content: value.content,
        titleHint: titleHint.length > 0 && titleHint.length <= MAX_TITLE_HINT_LENGTH ? titleHint : null,
        ruleNames: readRuleNames(value.ruleNames),
        referenceImages: readReferenceImages(value.referenceImages),
    }
}

/** 参考图张数与路径长度上限：与出图侧口径一致，超出直接丢弃 */
const MAX_REFERENCE_IMAGES = 3
const MAX_REFERENCE_PATH_LENGTH = 320

/**
 * 收窄参考图路径清单：只接受字符串数组，去空去重后按上限截断。
 * 关键约束：这里只做格式收窄，路径是否可读由宿主的参考图服务按登记表判定，
 * 前端不得凭此绕过选择流程。
 */
function readReferenceImages(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return []
    }
    const paths = value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item.length > 0 && item.length <= MAX_REFERENCE_PATH_LENGTH)
    return [...new Set(paths)].slice(0, MAX_REFERENCE_IMAGES)
}

/** 规则名上限：一次挂载的规则数量有限，超量或超长的名称一律丢弃 */
const MAX_RULE_NAMES = 10

/** 收窄规则名清单：只接受字符串数组，逐项截断后去重 */
function readRuleNames(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return []
    }
    const names = value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item.length > 0 && item.length <= MAX_MENTION_KEYWORD)
    return [...new Set(names)].slice(0, MAX_RULE_NAMES)
}

/** 校验 ai/draft 入参：只接受未发送正文与规则名，超长截断，避免异常载荷占用内存 */
function readDraftPayload(payload: unknown): {
    conversationId: string
    input: string
    ruleNames: string[]
} {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/draft 缺少参数')
    }
    const value = payload as {
        conversationId?: unknown
        input?: unknown
        ruleNames?: unknown
    }
    if (typeof value.conversationId !== 'string' || typeof value.input !== 'string') {
        throw new Error('ai/draft 参数类型不正确')
    }
    return {
        conversationId: value.conversationId,
        input: value.input.length > MAX_DRAFT_LENGTH ? value.input.slice(0, MAX_DRAFT_LENGTH) : value.input,
        ruleNames: readRuleNames(value.ruleNames),
    }
}

/** 校验 ai/selectModel 入参：只取字符串 modelId 与布尔 manual，长度超限截断 */
function readModelSelectionPayload(payload: unknown): { modelId: string; manual: boolean } {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/selectModel 缺少参数')
    }
    const { modelId, manual } = payload as { modelId?: unknown; manual?: unknown }
    if (modelId !== undefined && typeof modelId !== 'string') {
        throw new Error('ai/selectModel 参数类型不正确')
    }
    const value = typeof modelId === 'string' ? modelId.trim().slice(0, MAX_MODEL_ID_LENGTH) : ''
    return { modelId: value, manual: manual === true }
}

/** 审批 id 上限：与 SDK 的 tool_use_id 同量级，超出视为异常载荷 */
const MAX_PERMISSION_ID_LENGTH = 128
/** 改写路径上限：合法路径远短于此，超出直接拒绝 */
const MAX_PERMISSION_PATH_LENGTH = 512
/** 答案条数与单条长度上限：答案会并入工具入参发给模型，必须限制规模 */
const MAX_ANSWER_COUNT = 8
const MAX_ANSWER_LENGTH = 512

/**
 * 校验 ai/permissionDecision 入参：id 必须存在，路径与答案逐字段收窄后再交给服务层。
 * 关键约束：答案会并入工具入参发给模型，条数与长度都必须封顶，避免超长载荷撑爆上下文。
 */
function readPermissionDecisionPayload(payload: unknown): { id: string; decision: AiPermissionDecision } {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/permissionDecision 缺少参数')
    }
    const record = payload as { id?: unknown; decision?: unknown }
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    if (id.length === 0 || id.length > MAX_PERMISSION_ID_LENGTH) {
        throw new Error('ai/permissionDecision 缺少审批 id')
    }
    if (typeof record.decision !== 'object' || record.decision === null) {
        throw new Error('ai/permissionDecision 缺少审批结果')
    }
    const raw = record.decision as { allowed?: unknown; path?: unknown; answers?: unknown }
    const decision: AiPermissionDecision = { allowed: raw.allowed === true }
    if (typeof raw.path === 'string') {
        const path = raw.path.trim()
        if (path.length > MAX_PERMISSION_PATH_LENGTH) {
            throw new Error('ai/permissionDecision 路径过长')
        }
        decision.path = path
    }
    if (typeof raw.answers === 'object' && raw.answers !== null && !Array.isArray(raw.answers)) {
        const answers: Record<string, string> = {}
        for (const [key, value] of Object.entries(raw.answers).slice(0, MAX_ANSWER_COUNT)) {
            if (typeof value !== 'string') {
                continue
            }
            const trimmedKey = key.trim()
            const trimmedValue = value.trim()
            if (trimmedKey.length === 0 || trimmedKey.length > MAX_ANSWER_LENGTH) {
                continue
            }
            if (trimmedValue.length === 0 || trimmedValue.length > MAX_ANSWER_LENGTH) {
                continue
            }
            answers[trimmedKey] = trimmedValue
        }
        decision.answers = answers
    }
    return { id, decision }
}

/**
 * 校验 ai/usage 入参：模块与时间范围走白名单，页码与页大小只接受有限正整数。
 * 关键约束：缺省即「不筛模块 + 近 7 天 + 第一页」；时间范围以枚举下发，由宿主换算成起止时间，
 * 不接受任意时间字符串，避免时区与构造注入问题。
 */
function readUsageQueryPayload(payload: unknown): AiUsageQuery {
    const fallback: AiUsageQuery = { module: null, range: '7d', page: 1, pageSize: 20 }
    if (payload === undefined || payload === null) {
        return fallback
    }
    if (typeof payload !== 'object') {
        throw new Error('ai/usage 参数类型不正确')
    }
    const value = payload as {
        module?: unknown
        range?: unknown
        page?: unknown
        pageSize?: unknown
        force?: unknown
    }
    const rawModule = value.module
    if (rawModule !== undefined && rawModule !== null && !isAiUsageModule(rawModule)) {
        throw new Error('ai/usage 模块参数不合法')
    }
    const rawRange = value.range
    if (rawRange !== undefined && !isAiUsageRange(rawRange)) {
        throw new Error('ai/usage 时间范围不合法')
    }
    return {
        module: rawModule === undefined || rawModule === null ? null : rawModule,
        range: rawRange === undefined ? fallback.range : rawRange,
        page: readPositiveInt(value.page, fallback.page),
        pageSize: readPositiveInt(value.pageSize, fallback.pageSize),
        // 只接受布尔 true：其余形态一律视为普通查询，避免前端误传字符串触发全量重扫
        force: value.force === true,
    }
}

/** 校验 ai/usage/prompt 入参：只接受非空请求 id，长度与字符集由用量服务再校验一次 */
function readUsagePromptPayload(payload: unknown): string {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/usage/prompt 缺少参数')
    }
    const requestId = (payload as { requestId?: unknown }).requestId
    if (typeof requestId !== 'string' || requestId.length === 0) {
        throw new Error('ai/usage/prompt 参数类型不正确')
    }
    return requestId
}

/** 校验 ai/selectContextWindow 入参：只接受 0（跟随默认）或正整数档位，超量级上限视为异常载荷 */
function readContextWindowPayload(payload: unknown): number {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/selectContextWindow 缺少参数')
    }
    const raw = (payload as { tokens?: unknown }).tokens
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
        throw new Error('ai/selectContextWindow 参数类型不正确')
    }
    const value = Math.trunc(raw)
    if (value > MAX_CONTEXT_WINDOW_TOKENS) {
        throw new Error('ai/selectContextWindow 参数超出上限')
    }
    return value
}

/** 提及关键词上限：标题级短语足够，超长视为异常载荷 */
const MAX_MENTION_KEYWORD = 64
/** 提及路径上限：索引内的相对路径远短于此值 */
const MAX_MENTION_PATH = 400

/** 校验 ai/mention/search 入参：关键词按上限截断，空串由服务层直接返回空列表 */
function readKeywordPayload(payload: unknown, method: string): string {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error(`${method} 缺少参数`)
    }
    const keyword = (payload as { keyword?: unknown }).keyword
    if (typeof keyword !== 'string') {
        throw new Error(`${method} 参数类型不正确`)
    }
    return keyword.slice(0, MAX_MENTION_KEYWORD)
}

/** 校验 ai/reference/add 入参：相对语料路径 + 条目起始行，行范围由宿主重新解析得出 */
function readReferencePayload(payload: unknown): { file: string; startLine: number } {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/reference/add 缺少参数')
    }
    const { file, startLine } = payload as { file?: unknown; startLine?: unknown }
    if (typeof file !== 'string' || file.length === 0 || file.length > MAX_MENTION_PATH) {
        throw new Error('ai/reference/add 参数类型不正确')
    }
    if (typeof startLine !== 'number' || !Number.isInteger(startLine) || startLine < 1) {
        throw new Error('ai/reference/add 参数类型不正确')
    }
    return { file, startLine }
}

/** 可选行号：缺省或 null 表示整篇引用，其余必须是正整数 */
function readOptionalLine(value: unknown): number | null {
    if (value === undefined || value === null) {
        return null
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
        throw new Error('ai/mention/add 行号参数不正确')
    }
    return value
}

/**
 * 校验 ai/mention/add 入参：只接受相对索引路径，绝对路径与超长值一律拒绝。
 * 行范围可选，来自输入框粘贴的 `@zhai\...md:42`；区间倒序直接拒绝，避免下游按 slice 取到空内容。
 */
function readMentionPathPayload(payload: unknown): { path: string; startLine: number | null; endLine: number | null } {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/mention/add 缺少参数')
    }
    const { path: target, startLine, endLine } = payload as { path?: unknown; startLine?: unknown; endLine?: unknown }
    if (typeof target !== 'string' || target.length === 0 || target.length > MAX_MENTION_PATH) {
        throw new Error('ai/mention/add 参数类型不正确')
    }
    const start = readOptionalLine(startLine)
    const end = readOptionalLine(endLine)
    if (start !== null && end !== null && end < start) {
        throw new Error('ai/mention/add 行号区间不合法')
    }
    return { path: target, startLine: start, endLine: end }
}

/** 校验 ai/selectEffort 入参：null 表示跟随模型默认，其余必须是白名单取值 */
function readEffortPayload(payload: unknown): AiReasoningEffort | null {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/selectEffort 缺少参数')
    }
    const raw = (payload as { effort?: unknown }).effort
    if (raw === null || raw === undefined) {
        return null
    }
    if (!isAiReasoningEffort(raw)) {
        throw new Error('ai/selectEffort 参数不正确')
    }
    return raw
}

/** 读取有限正整数：非法值回落默认值，避免 NaN 进入偏移量计算 */
function readPositiveInt(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.trunc(value) : fallback
}

/** 上下文来源分类白名单：三个筛选维度，不接受任意字符串 */
const CONTEXT_SOURCE_SCOPES: readonly AiContextSourceScope[] = ['notebook', 'account', 'project']

/** 上下文候选分类白名单：设定不在其中，它按文档分节单独选取 */
const CONTEXT_ITEM_KINDS: readonly AiContextItemKind[] = ['note', 'article', 'chapter', 'character', 'outline']

/** 批量添加上限：远超单会话条数上限即可，超出视为异常载荷 */
const MAX_CONTEXT_ADD_ITEMS = 20

/** 校验 ai/context/sources 入参：只接受三个来源分类 */
function readContextSourceScope(payload: unknown): AiContextSourceScope {
    const raw = typeof payload === 'object' && payload !== null ? (payload as { scope?: unknown }).scope : undefined
    const scope = CONTEXT_SOURCE_SCOPES.find((item) => item === raw)
    if (scope === undefined) {
        throw new Error('ai/context/sources 参数非法：scope 须为 notebook / account / project')
    }
    return scope
}

/** 校验 ai/context/query 入参：分类走白名单，来源 id 与关键词按上限截断 */
function readContextQueryPayload(payload: unknown): AiContextQueryRequest {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/context/query 缺少参数')
    }
    const { kind, sourceId, keyword, offset, limit } = payload as {
        kind?: unknown
        sourceId?: unknown
        keyword?: unknown
        offset?: unknown
        limit?: unknown
    }
    const itemKind = CONTEXT_ITEM_KINDS.find((item) => item === kind)
    if (itemKind === undefined) {
        throw new Error('ai/context/query 参数非法：kind 须为 note / article / chapter / character / outline')
    }
    return {
        kind: itemKind,
        sourceId: typeof sourceId === 'string' && sourceId.length > 0 ? sourceId.slice(0, MAX_MENTION_PATH) : undefined,
        keyword: typeof keyword === 'string' ? keyword.slice(0, MAX_MENTION_KEYWORD) : undefined,
        offset: typeof offset === 'number' && Number.isFinite(offset) && offset > 0 ? Math.trunc(offset) : 0,
        limit: readPositiveInt(limit, 20),
    }
}

/** 校验 ai/context/sections 入参：作品目录 + 文档键白名单，文件名映射留在宿主 */
function readDocSectionsPayload(payload: unknown): { dirPath: string; doc: PressDocKey } {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/context/sections 缺少参数')
    }
    const { dirPath, doc } = payload as { dirPath?: unknown; doc?: unknown }
    if (typeof dirPath !== 'string' || dirPath.length === 0 || dirPath.length > MAX_MENTION_PATH) {
        throw new Error('ai/context/sections 参数非法：dirPath 须为相对作品目录')
    }
    const docKey = PRESS_DOC_KEYS.find((item) => item === doc)
    if (docKey === undefined) {
        throw new Error('ai/context/sections 参数非法：doc 不在文档白名单内')
    }
    return { dirPath, doc: docKey }
}

/** 内联上下文标签 / 去重键 / 作用域长度上限：仅作展示与会话键，不参与路径拼接 */
const MAX_INLINE_LABEL_LENGTH = 120
const MAX_INLINE_URI_LENGTH = 300
const MAX_INLINE_SCOPE_LENGTH = 300

/** 校验 ai/context/addInline 入参：逐字段收窄，正文超上限直接拒绝，不截断草稿快照 */
function readInlineContextPayload(payload: unknown): AiContextAddInlineRequest {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/context/addInline 缺少参数')
    }
    const { label, text, uri, scope, kind } = payload as {
        label?: unknown
        text?: unknown
        uri?: unknown
        scope?: unknown
        kind?: unknown
    }
    if (typeof label !== 'string' || label.trim().length === 0 || label.trim().length > MAX_INLINE_LABEL_LENGTH) {
        throw new Error('ai/context/addInline 标签非法')
    }
    if (typeof text !== 'string' || text.length === 0 || text.length > MAX_CONTEXT_CHARS) {
        throw new Error('ai/context/addInline 正文非法或超长')
    }
    if (typeof uri !== 'string' || uri.trim().length === 0 || uri.trim().length > MAX_INLINE_URI_LENGTH) {
        throw new Error('ai/context/addInline 去重键非法')
    }
    if (scope !== undefined && (typeof scope !== 'string' || scope.trim().length > MAX_INLINE_SCOPE_LENGTH)) {
        throw new Error('ai/context/addInline 作用域非法')
    }
    if (kind !== undefined && kind !== 'volumeOutline' && kind !== 'chapterOutline') {
        throw new Error('ai/context/addInline 引用类型非法')
    }
    return {
        label: label.trim(),
        text,
        uri: uri.trim(),
        scope: typeof scope === 'string' && scope.trim().length > 0 ? scope.trim() : undefined,
        kind: kind === 'volumeOutline' || kind === 'chapterOutline' ? kind : undefined,
    }
}

/** 校验 ai/context/add 入参：逐项收窄路径与行范围，任一项非法即拒绝整批 */
function readContextAddPayload(payload: unknown): AiContextAddRequest {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('ai/context/add 缺少参数')
    }
    const { items } = payload as { items?: unknown }
    if (!Array.isArray(items) || items.length === 0 || items.length > MAX_CONTEXT_ADD_ITEMS) {
        throw new Error('ai/context/add 参数非法：items 须为 1~20 项')
    }
    const targets = items.map((item) => {
        if (typeof item !== 'object' || item === null) {
            throw new Error('ai/context/add 参数非法：条目须为对象')
        }
        const {
            path: target,
            startLine,
            endLine,
        } = item as {
            path?: unknown
            startLine?: unknown
            endLine?: unknown
        }
        if (typeof target !== 'string' || target.length === 0 || target.length > MAX_MENTION_PATH) {
            throw new Error('ai/context/add 参数非法：path 须为相对路径')
        }
        const start = readOptionalLine(startLine)
        const end = readOptionalLine(endLine)
        if (start !== null && end !== null && end < start) {
            throw new Error('ai/context/add 参数非法：行号区间倒序')
        }
        return start === null ? { path: target } : { path: target, startLine: start, endLine: end ?? start }
    })
    return { items: targets }
}

/** 收窄公众号账号快照：跨路由取数按不可信输入处理，缺字段的账号直接跳过 */
function readAccountSnapshot(raw: unknown): ContextSourceAccount[] {
    if (typeof raw !== 'object' || raw === null) {
        return []
    }
    const { accounts } = raw as { accounts?: unknown }
    if (!Array.isArray(accounts)) {
        return []
    }
    return accounts.flatMap((item) => {
        if (typeof item !== 'object' || item === null) {
            return []
        }
        const { appId, name } = item as { appId?: unknown; name?: unknown }
        return typeof appId === 'string' && typeof name === 'string' && appId.length > 0 ? [{ appId, name }] : []
    })
}

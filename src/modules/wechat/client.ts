/**
 * 公众号接口客户端：换取 access_token，并把微信错误码归一为账号状态与可执行提示。
 * 复用约定：统一走 Node 内置 fetch，不引入第三方 SDK；超时用 AbortSignal.timeout，
 * 错误码文案集中在本文件的错误表，服务层与界面不再各自拼接提示。
 * 关键约束：只做网络与报文收窄，不写库、不缓存（Token 缓存与并发去重见 tokenService）；
 * 平台返回的 errmsg 只作辅助信息，面向用户的提示以本表的 hint 为准，避免出现英文原文；
 * 密钥不得进入日志或错误消息。
 */
import type { WechatAccountStatus } from '@shared/types/wechat'
import {
    DRAFT_ADD_ENDPOINT,
    DRAFT_UPDATE_ENDPOINT,
    FREEPUBLISH_GET_ENDPOINT,
    FREEPUBLISH_SUBMIT_ENDPOINT,
    MATERIAL_ENDPOINT,
} from './endpoints'
import { ProxyClientError } from './proxySession'
import type { InvokeRequest } from './proxyInvoke'

/** 中转传输装配：由激活层在扩展启动时注入一次，client 不感知会话与签名细节 */
export interface WechatProxyTransport {
    /** 发起一次业务动作，返回已解包的 data */
    readonly invoke: (request: InvokeRequest) => Promise<{ data: Record<string, unknown> | null }>
}

let proxyTransport: WechatProxyTransport | null = null

/** 注入中转传输：扩展激活时调用；重复调用以最后一次为准 */
export function configureWechatProxy(transport: WechatProxyTransport): void {
    proxyTransport = transport
}

/** 调用失败形态：与各 Outcome 的 `{ ok: false, errorCode, message }` 同形 */
interface InvokeFailure {
    readonly ok: false
    readonly errorCode: number
    readonly message: string
}

/** 收窄普通对象 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 经中转平台发起一次业务动作，并把中转层错误转成各 Outcome 的失败形态。
 * 关键约束：云端的 message 已是中文可执行提示，优先采用；只有它为空时才回落到本地错误表，
 * 避免两处文案口径漂移。
 */
export async function invokeWechatAction(
    request: InvokeRequest,
): Promise<{ ok: true; data: Record<string, unknown> } | InvokeFailure> {
    if (proxyTransport === null) {
        return {
            ok: false,
            errorCode: NETWORK_ERROR_CODE,
            message: '尚未配置中转平台地址：请在「宅写作：公众号中转」中填写后重试',
        }
    }
    try {
        const result = await proxyTransport.invoke(request)
        return { ok: true, data: result.data ?? {} }
    } catch (error) {
        if (error instanceof ProxyClientError) {
            return { ok: false, errorCode: error.errcode ?? NETWORK_ERROR_CODE, message: error.message }
        }
        if (error instanceof Error) {
            return { ok: false, errorCode: NETWORK_ERROR_CODE, message: `调用中转平台失败：${error.message}` }
        }
        throw error
    }
}

/** 账号标识：`appId` 即云端账号别名；`expiresIn` 仅保留既有返回形状，无实际过期 */
export interface WechatTokenGrant {
    appId: string
    expiresIn: number
}

/** 鉴权结果：失败时携带已归一的错误码与消息，由服务层落库为账号状态 */
export type WechatAuthOutcome =
    { ok: true; token: WechatTokenGrant } | { ok: false; errorCode: number; message: string }

/** 错误码归一结果：状态决定列表色点，提示给出下一步动作 */
export interface WechatErrorHint {
    status: WechatAccountStatus
    hint: string
}

/** 微信错误码 → 状态与提示：键为字符串，便于容纳负数错误码 */
const ERROR_HINTS: Readonly<Record<string, WechatErrorHint>> = {
    '40164': {
        status: 'error',
        hint: '调用方 IP 不在公众号后台的 IP 白名单内：请把当前出口 IP 加入「设置与开发 → 基本配置 → IP 白名单」。',
    },
    '40001': { status: 'error', hint: 'AppSecret 不正确或已被重置，请重新填写密钥。' },
    '40013': { status: 'error', hint: 'AppID 无效，请核对公众号后台的开发者 ID。' },
    '40125': { status: 'error', hint: 'AppSecret 无效，请重新填写密钥。' },
    '45009': { status: 'limited', hint: '接口调用超过当日额度，请稍后再试。' },
    '48001': { status: 'limited', hint: '该账号未获得此接口权限（通常需要认证主体）。' },
    '61500': { status: 'error', hint: '日期格式有误，请按 YYYY-MM-DD 重新选择。' },
    '61501': { status: 'error', hint: '查询跨度超过该统计接口的单次上限，请缩小时间范围。' },
    '61503': { status: 'error', hint: '所选日期的数据尚未生成，请在次日 8 点后重试。' },
    '-1': { status: 'error', hint: '微信服务器繁忙，请稍后重试。' },
}

/** 未知错误码的兜底提示 */
const FALLBACK_HINT: WechatErrorHint = { status: 'error', hint: '鉴权失败，请检查 AppID 与 AppSecret 后重试。' }

/** 网络层失败的错误码：0 表示没有拿到平台响应，与服务端错误码区分 */
export const NETWORK_ERROR_CODE = 0

/**
 * 归一微信错误码：未登记的错误码回落到通用提示，不把 errmsg 原文透给用户。
 * 关键约束：返回的状态只能是 error 或 limited，成功态由调用方按 ok 分支给出。
 */
export function describeWechatError(errorCode: number): WechatErrorHint {
    return ERROR_HINTS[String(errorCode)] ?? FALLBACK_HINT
}

/** 菜单类错误码的专属提示：名称长度、权限等与鉴权语义不同，不能复用鉴权兜底文案 */
const MENU_ERROR_HINTS: Readonly<Record<string, string>> = {
    '40018': '菜单名称超出长度限制：一级不超过 16 字节（约 4 个汉字），二级不超过 60 字节（约 8 个汉字）',
    '40001': 'AppSecret 不正确或已被重置，请重新填写密钥',
    '40164': '调用方 IP 不在白名单：请把当前出口 IP 加入公众号后台的 IP 白名单',
    '42001': 'access_token 已过期，请重试',
    '45009': '接口调用超过当日额度，请稍后再试',
    '48001': '该账号未获得菜单接口权限，通常需要认证主体',
}

/** 菜单错误码 → 可执行提示，未登记的码走菜单兜底 */
export function describeMenuError(errorCode: number): string {
    return MENU_ERROR_HINTS[String(errorCode)] ?? '菜单操作失败，请稍后重试'
}

/**
 * 留言类错误码：平台为留言接口定义了 88xxx 专属码，不能落到「鉴权失败」兜底文案。
 * 40001 / 42001 仍需回落到通用表——它们是 Token 失效，由服务层负责刷新重试；
 * 已回复（88005）在本层保留专用提示，但服务层会拦截它并走「先删后加」流程，不会展示给用户。
 */
const COMMENT_ERROR_HINTS: Readonly<Record<string, string>> = {
    '88000': '该账号未开通留言功能或未完成认证，请先在公众号后台开通并认证',
    '88001': '该图文不存在，请用当前版本重新群发后再试',
    '88002': '文章存在敏感信息，平台已限制评论功能',
    '88003': '精选留言数已达上限，请先取消部分精选再试',
    '88004': '该留言已被读者删除，无法操作',
    '88005': '该留言已经回复过，请修改回复而不是重复回复',
    '88007': '回复内容为空或超出长度限制（最多 300 字）',
    '88008': '该留言不存在，可能已被删除，请刷新列表后重试',
    '88010': '单次获取的留言条数超出平台限制，请稍后重试',
    '87009': '平台签名校验失败，请稍后重试',
}

/** 留言错误码 → 可执行提示：未登记的码先查留言表，再回落通用表 */
export function describeCommentError(errorCode: number): string {
    return COMMENT_ERROR_HINTS[String(errorCode)] ?? describeWechatError(errorCode).hint
}

/** 通用 JSON 接口结果：payload 为已确认成功的原始报文 */
export type WechatJsonOutcome =
    { ok: true; payload: Record<string, unknown> } | { ok: false; errorCode: number; message: string }

/**
 * 通用 POST JSON：所有业务请求经中转平台转发，`account` 为账号标识（别名即 AppID）、`action` 为动作名。
 * 关键约束：只返回成功报文，失败一律归一到错误分支，调用方无需逐处判错；
 * 网络失败用 NETWORK_ERROR_CODE、上游业务错误用真实 errcode 表达，便于界面判断是否值得重试。
 * `_timeoutMs` 仅为兼容既有调用点的位置参数保留——超时由中转层的 65 秒约定统一管理。
 */
export async function postWechatJson(
    account: string,
    action: string,
    body: unknown,
    _timeoutMs?: number,
    describeError: (errorCode: number) => string = (errorCode) => describeWechatError(errorCode).hint,
): Promise<WechatJsonOutcome> {
    const outcome = await invokeWechatAction({ account, action, ...(isPlainObject(body) ? { body } : {}) })
    if (!outcome.ok) {
        return {
            ok: false,
            errorCode: outcome.errorCode,
            message: outcome.message.length > 0 ? outcome.message : describeError(outcome.errorCode),
        }
    }
    return { ok: true, payload: outcome.data }
}

/** 永久图片素材接口 */

/** 上传图片的入参：调用方负责读出字节并声明 MIME（云端会再按魔数校验） */
export interface WechatImageUploadInput {
    bytes: Uint8Array
    fileName: string
    mimeType: string
}

/** 素材上传结果：成功返回可访问 URL 与 media_id，失败返回归一后的提示 */
export type WechatMaterialOutcome =
    { ok: true; mediaId: string; url: string } | { ok: false; errorCode: number; message: string }

/** 素材类错误码的专属提示：与鉴权的错误语义不同，不能复用鉴权文案 */
const MATERIAL_ERROR_HINTS: Readonly<Record<string, string>> = {
    '40005': '图片格式不支持，请改用 jpg 或 png',
    '40006': '图片超过 10MB 上限，请压缩后再试',
    '40007': '图片文件无效，请确认文件未损坏',
    '45009': '素材接口今日额度已用完，请明天再试或复用已有素材',
    '40164': '调用方 IP 不在白名单：请把当前出口 IP 加入公众号后台的 IP 白名单',
}

/** 素材错误码 → 可执行提示：未登记的码给出通用说明，不透出英文 errmsg */
function describeMaterialError(errorCode: number): string {
    return MATERIAL_ERROR_HINTS[String(errorCode)] ?? '素材上传失败，请稍后重试或更换图片'
}

/** 收窄素材响应：成功必须有 media_id 与 url */
function parseMaterialPayload(
    raw: unknown,
): { kind: 'ok'; mediaId: string; url: string } | { kind: 'error'; errorCode: number } {
    if (typeof raw !== 'object' || raw === null) {
        return { kind: 'error', errorCode: -1 }
    }
    const candidate = raw as { media_id?: unknown; url?: unknown; errcode?: unknown }
    if (typeof candidate.media_id === 'string' && candidate.media_id.length > 0 && typeof candidate.url === 'string') {
        return { kind: 'ok', mediaId: candidate.media_id, url: candidate.url }
    }
    return { kind: 'error', errorCode: typeof candidate.errcode === 'number' ? candidate.errcode : -1 }
}

/** 草稿箱接口：新增与更新同一份内容的不同动作 */

/** 单篇草稿内容：字段名按平台要求映射为 snake_case */
export interface WechatDraftArticle {
    title: string
    author: string
    digest: string
    /** 内联样式后的正文 HTML */
    content: string
    /** 封面素材 ID：平台强制要求 */
    thumbMediaId: string
    needOpenComment: boolean
    onlyFansCanComment: boolean
}

/** 草稿提交结果 */
export type WechatDraftOutcome = { ok: true; mediaId: string } | { ok: false; errorCode: number; message: string }

/** 草稿类错误码的专属提示：与鉴权、素材的语义不同，不能复用 */
const DRAFT_ERROR_HINTS: Readonly<Record<string, string>> = {
    '40007': '素材或草稿 ID 无效，请重新生成草稿',
    '45166': '正文内容未通过平台校验，请检查敏感词与外部链接',
    '45009': '接口调用超过当日额度，请稍后再试',
    '40164': '调用方 IP 不在白名单：请把当前出口 IP 加入公众号后台的 IP 白名单',
    '40001': 'AppSecret 不正确或已被重置，请重新填写密钥',
}

/** 草稿错误码 → 可执行提示 */
export function describeDraftError(errorCode: number): string {
    return DRAFT_ERROR_HINTS[String(errorCode)] ?? '草稿提交失败，请稍后重试'
}

/** 收窄草稿响应：成功必须带 media_id */
function parseDraftPayload(raw: unknown): { kind: 'ok'; mediaId: string } | { kind: 'error'; errorCode: number } {
    if (typeof raw !== 'object' || raw === null) {
        return { kind: 'error', errorCode: -1 }
    }
    const candidate = raw as { media_id?: unknown; errcode?: unknown }
    if (typeof candidate.media_id === 'string' && candidate.media_id.length > 0) {
        return { kind: 'ok', mediaId: candidate.media_id }
    }
    return { kind: 'error', errorCode: typeof candidate.errcode === 'number' ? candidate.errcode : -1 }
}

/**
 * 提交草稿：传 mediaId 时更新既有草稿，否则新建。
 * 关键约束：平台不支持幂等键，重复调用会新增草稿，是否复用由调用方按本地 media_id 决定；
 * 请求体字段名必须与平台一致（thumb_media_id / need_open_comment 等），拼错会被静默忽略。
 */
export async function submitWechatDraft(
    account: string,
    articles: WechatDraftArticle[],
    mediaId?: string,
): Promise<WechatDraftOutcome> {
    const isUpdate = mediaId !== undefined && mediaId.length > 0

    const payloadArticles = articles.map((article) => ({
        title: article.title,
        author: article.author,
        digest: article.digest,
        content: article.content,
        content_source_url: '',
        thumb_media_id: article.thumbMediaId,
        need_open_comment: article.needOpenComment ? 1 : 0,
        only_fans_can_comment: article.onlyFansCanComment ? 1 : 0,
    }))
    const body = isUpdate ? { media_id: mediaId, index: 0, articles: payloadArticles } : { articles: payloadArticles }

    // draft.add 为非幂等动作，幂等键由调用层按正文内容派生；draft.update 是覆盖语义，不需要键
    const outcome = await invokeWechatAction({
        account,
        action: isUpdate ? DRAFT_UPDATE_ENDPOINT : DRAFT_ADD_ENDPOINT,
        body,
    })
    if (!outcome.ok) {
        return {
            ok: false,
            errorCode: outcome.errorCode,
            message: outcome.message.length > 0 ? outcome.message : describeDraftError(outcome.errorCode),
        }
    }

    const payload = parseDraftPayload(outcome.data)
    if (payload.kind === 'ok') {
        return { ok: true, mediaId: payload.mediaId }
    }
    return { ok: false, errorCode: payload.errorCode, message: describeDraftError(payload.errorCode) }
}

/** 发布接口：提交异步发布任务与查询其结果 */

/**
 * 提交发布的结果：msgDataId 是留言接口的定位标识，平台可能不返回（部分主体或旧接口），
 * 因此保留为可选，缺失时留言分区据此给出明确提示而不是空列表。
 */
export type WechatFreepublishOutcome =
    { ok: true; publishId: string; msgDataId?: string } | { ok: false; errorCode: number; message: string }

/** 发布状态：pending 表示平台仍在处理，articleId 供 article_id 类型菜单直接下发 */
export type WechatPublishState =
    | { ok: true; state: 'published'; articleUrl?: string; articleId?: string }
    | { ok: true; state: 'pending' }
    | { ok: true; state: 'failed'; message: string }
    | { ok: false; errorCode: number; message: string }

/** 发布类错误码的专属提示：未认证主体是最常见的失败原因，提示要直接给出替代路径 */
const PUBLISH_ERROR_HINTS: Readonly<Record<string, string>> = {
    '48001': '该账号没有发布权限，通常是未认证主体：草稿已在后台，请到公众号后台手动群发',
    '45009': '群发次数已用完：订阅号每天 1 次、服务号每月 4 次，请等额度恢复后再发',
    '40164': '调用方 IP 不在白名单：请把当前出口 IP 加入公众号后台的 IP 白名单',
    '40001': 'AppSecret 不正确或已被重置，请重新填写密钥',
    '53503': '内容未通过平台审核，请检查敏感词与外部链接',
    '53504': '内容未通过平台审核，请检查敏感词与外部链接',
}

/** 发布错误码 → 可执行提示 */
export function describePublishError(errorCode: number): string {
    return PUBLISH_ERROR_HINTS[String(errorCode)] ?? '群发失败，请稍后重试'
}

/** 发布状态码 → 语义：0 成功、1 发布中、其余按失败处理并给出平台失败类型 */
function readPublishState(code: number): { state: 'published' | 'pending' | 'failed'; message: string } {
    switch (code) {
        case 0:
            return { state: 'published', message: '' }
        case 1:
            return { state: 'pending', message: '' }
        case 2:
            return { state: 'failed', message: '原创校验未通过，请到公众号后台查看原因' }
        case 4:
            return { state: 'failed', message: '内容未通过平台审核，请检查敏感词与外部链接' }
        case 5:
        case 6:
            return { state: 'failed', message: '发布内容已被删除，请到公众号后台确认' }
        default:
            return { state: 'failed', message: '平台发布失败，请到公众号后台查看原因' }
    }
}

/**
 * 提交群发：把草稿箱里的 media_id 交给平台异步发布。
 * 关键约束：接口成功只代表「任务已受理」，真正是否发布成功要看 freepublish/get；
 * 未认证主体会返回 48001，此处按可执行提示返回，不作为异常抛出。
 */
export async function submitWechatFreepublish(
    account: string,
    mediaId: string,
): Promise<WechatFreepublishOutcome> {
    // 发布不可撤销：用草稿 media_id 作操作标识，让「同一次提交」的重试拿到同一个幂等键。
    // 副作用是同一草稿不能二次群发——这正是要防的事故，界面据此提示「该草稿已提交过发布」。
    const outcome = await invokeWechatAction({
        account,
        action: FREEPUBLISH_SUBMIT_ENDPOINT,
        body: { media_id: mediaId },
        operationKey: `freepublish:${mediaId}`,
    })
    if (!outcome.ok) {
        return {
            ok: false,
            errorCode: outcome.errorCode,
            message: outcome.message.length > 0 ? outcome.message : describePublishError(outcome.errorCode),
        }
    }

    const raw = outcome.data
    const publishId = raw['publish_id']
    if (typeof publishId === 'string' && publishId.length > 0) {
        // msg_data_id 在部分接口里是数字，统一转成字符串存储
        const rawMsgDataId = raw['msg_data_id']
        const msgDataId =
            typeof rawMsgDataId === 'string'
                ? rawMsgDataId
                : typeof rawMsgDataId === 'number'
                  ? String(rawMsgDataId)
                  : undefined
        return {
            ok: true,
            publishId,
            ...(msgDataId === undefined ? {} : { msgDataId }),
        }
    }
    return { ok: false, errorCode: -1, message: describePublishError(-1) }
}

/**
 * 查询发布状态：成功后回传首篇文章的永久链接与顶层 article_id，供界面查看与菜单下发。
 * 关键约束：article_detail 可能缺省（发布中），此时只返回 pending，不猜测结果；
 * article_id 是 article_id 类型菜单的唯一依据，缺失时不构造空值。
 */
export async function fetchWechatPublishState(
    account: string,
    publishId: string,
): Promise<WechatPublishState> {
    const outcome = await invokeWechatAction({
        account,
        action: FREEPUBLISH_GET_ENDPOINT,
        body: { publish_id: publishId },
    })
    if (!outcome.ok) {
        return {
            ok: false,
            errorCode: outcome.errorCode,
            message: outcome.message.length > 0 ? outcome.message : describePublishError(outcome.errorCode),
        }
    }

    const raw = outcome.data
    const statusCode = typeof raw['publish_status'] === 'number' ? raw['publish_status'] : -1
    const state = readPublishState(statusCode)
    if (state.state === 'published') {
        const articleDetail = raw['article_detail']
        const items: unknown = isPlainObject(articleDetail) ? articleDetail['item'] : undefined
        const firstItem: unknown = Array.isArray(items) ? items[0] : undefined
        const firstUrl: unknown = isPlainObject(firstItem) ? firstItem['article_url'] : undefined
        const articleId = raw['article_id']
        return {
            ok: true,
            state: 'published',
            ...(typeof firstUrl === 'string' ? { articleUrl: firstUrl } : {}),
            ...(typeof articleId === 'string' && articleId.length > 0 ? { articleId } : {}),
        }
    }
    if (state.state === 'pending') {
        return { ok: true, state: 'pending' }
    }
    return { ok: true, state: 'failed', message: state.message }
}

/**
 * 上传图片为永久素材。
 * 关键约束：二进制走 `file` 字段（base64）而不是 JSON 体，由云端重建成 multipart 转发，
 * 字段名固定 `media`；MIME 与文件头魔数的校验在云端完成，本层只做声明；
 * 上传属非幂等动作，幂等键按「类型 + 文件内容摘要」派生，同一文件重复点击不会重复占用素材额度。
 */
export async function uploadWechatImageMaterial(
    account: string,
    input: WechatImageUploadInput,
): Promise<WechatMaterialOutcome> {
    const outcome = await invokeWechatAction({
        account,
        action: MATERIAL_ENDPOINT,
        query: { type: 'image' },
        file: {
            name: input.fileName,
            mime: input.mimeType,
            dataBase64: Buffer.from(new Uint8Array(input.bytes)).toString('base64'),
        },
    })
    if (!outcome.ok) {
        return {
            ok: false,
            errorCode: outcome.errorCode,
            message: outcome.message.length > 0 ? outcome.message : describeMaterialError(outcome.errorCode),
        }
    }

    const payload = parseMaterialPayload(outcome.data)
    if (payload.kind === 'ok') {
        return { ok: true, mediaId: payload.mediaId, url: payload.url }
    }
    return { ok: false, errorCode: payload.errorCode, message: describeMaterialError(payload.errorCode) }
}

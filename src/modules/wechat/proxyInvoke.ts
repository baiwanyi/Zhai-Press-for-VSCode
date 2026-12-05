/**
 * 统一业务调用入口：业务 Service 只调 `invoke()`，不接触 HTTP 细节、不手写幂等键。
 * 复用约定：会话与令牌由 ProxySession 负责（Bearer），签名由 proxySigner 负责，幂等键按 5.1.6 的
 * 派生规则由 proxyIdempotency 生成；响应按 5.1.4 的统一包络解包，`ok` 是唯一业务分支依据。
 * 关键约束：非幂等动作必须带幂等键，键由业务内容或**持久化的操作 ID** 稳定派生——无业务主键的
 * 操作（发布、群发）必须传入 `operationKey`，否则直接拒绝，绝不用随机值兜底。
 */
import { ProxyClientError } from '@modules/cloudbase/deviceAuth/proxySession'
import type { ProxySession } from '@modules/cloudbase/deviceAuth/proxySession'
import { deriveIdempotencyKey, resolveOperationId } from './proxyIdempotency'
import type { OperationIdStore } from './proxyIdempotency'

/** 非幂等动作：缺失幂等键会被云端 400 拒绝，这里提前拦截并给出可执行提示 */
const NON_IDEMPOTENT_ACTIONS: readonly string[] = [
    'draft.add',
    'material.add_material',
    'freepublish.submit',
    'comment.reply.add',
    'tag.create',
    'qrcode.create',
]

/** 无业务主键的动作：必须由调用方提供 operationKey，用持久化的操作 ID 派生键 */
const ACTIONS_REQUIRING_OPERATION_ID: readonly string[] = ['freepublish.submit']

/** 上传载荷 */
export interface InvokeFile {
    readonly name: string
    readonly mime: string
    readonly dataBase64: string
}

/** 一次业务调用的入参 */
export interface InvokeRequest {
    /** 账号别名：按云端约定等于公众号 AppID，由 tokenService 统一解析后填入 */
    readonly account: string
    /** 动作名，必须在云端动作表内 */
    readonly action: string
    /** 仅上传类动作需要，如 `{ type: 'image' }` */
    readonly query?: Record<string, string>
    /** 原样透传给上游的 JSON 体 */
    readonly body?: Record<string, unknown>
    /** 仅上传类动作使用 */
    readonly file?: InvokeFile
    /** 无业务主键的动作必填：稳定的业务标识，如 `freepublish:${mediaId}` */
    readonly operationKey?: string
}

/** 调用结果：data 与 meta 已解包，binary 场景下 data 含 contentType + base64 */
export interface InvokeResult {
    readonly data: Record<string, unknown> | null
    readonly attempts: number
    readonly durationMs: number
    readonly isReplayed: boolean
    readonly isBinary: boolean
    readonly requestId: string
}

/** invoke 依赖 */
export interface ProxyInvokeDeps {
    readonly session: ProxySession
    /** 操作 ID 持久化实现，无业务主键的动作必需 */
    readonly operationIdStore?: OperationIdStore
}

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 按动作取「参与幂等键派生」的业务载荷。
 * 只取真正决定业务实体的字段：多带无关字段会让同一个操作因时间戳之类的噪声派生出不同键。
 */
export function resolveIdempotencyPayload(request: InvokeRequest, operationId: string | null): unknown {
    const body = request.body ?? {}
    switch (request.action) {
        case 'draft.add':
            return { articles: body['articles'] ?? [] }
        case 'tag.create':
            return { name: isRecord(body['tag']) ? body['tag']['name'] : undefined }
        case 'qrcode.create':
            return body
        case 'comment.reply.add':
            return {
                msgDataId: body['msg_data_id'],
                userCommentId: body['user_comment_id'],
                content: body['content'],
            }
        case 'material.add_material':
            return { type: request.query?.['type'] ?? 'image', fileDigest: digestOfFile(request.file) }
        case 'freepublish.submit':
            return { mediaId: body['media_id'], operationId }
        default:
            return body
    }
}

/** 文件内容摘要：用 base64 长度与首尾片段做轻量指纹，避免对整个文件再算一次 sha256 */
function digestOfFile(file: InvokeFile | undefined): string {
    if (file === undefined) {
        return 'no-file'
    }
    const payload = file.dataBase64
    const head = payload.slice(0, 64)
    const tail = payload.slice(-64)
    return `${file.mime}:${payload.length}:${head}:${tail}`
}

/**
 * 按 5.1.6 派生幂等键：只读与覆盖类写返回 null，非幂等写必须给出键。
 * 独立成导出函数（而非 ProxyInvoker 的私有方法）是为了让单测能直接校验派生结果，
 * 不必构造一个假的 ProxySession。
 */
export async function buildInvokeIdempotencyKey(
    request: InvokeRequest,
    operationIdStore: OperationIdStore | undefined,
): Promise<string | null> {
    if (!NON_IDEMPOTENT_ACTIONS.includes(request.action)) {
        return null
    }
    let operationId: string | null = null
    if (ACTIONS_REQUIRING_OPERATION_ID.includes(request.action)) {
        if (request.operationKey === undefined || operationIdStore === undefined) {
            throw new ProxyClientError(
                'IDEMPOTENCY_KEY_REQUIRED',
                '该操作需要在本地持久化操作 ID 后才能重试，请关闭后重开功能面板再试',
                400,
                false,
            )
        }
        operationId = await resolveOperationId(operationIdStore, request.operationKey)
    }
    const derived = deriveIdempotencyKey(
        request.action,
        request.account,
        resolveIdempotencyPayload(request, operationId),
    )
    // 云端要求 8~128 个可打印 ASCII 字符，sha256 十六进制正好 64 位
    return derived
}

/**
 * 统一业务调用。
 * 幂等键在内部派生：非幂等动作缺键这里就报错，不会把「靠自觉」带到云端。
 */
export class ProxyInvoker {
    private readonly deps: ProxyInvokeDeps

    public constructor(deps: ProxyInvokeDeps) {
        this.deps = deps
    }

    /** 发起一次业务动作 */
    public async invoke(request: InvokeRequest): Promise<InvokeResult> {
        const sessionToken = await this.deps.session.ensureSession()
        const idempotencyKey = await buildInvokeIdempotencyKey(request, this.deps.operationIdStore)
        const headers: Record<string, string> = {
            Authorization: `Bearer ${sessionToken}`,
            // 冗余日志标记：服务端只信 body 的 action，该头不参与路由与授权
            'X-Wx-Action': request.action,
            ...(idempotencyKey === null ? {} : { 'X-Wx-Idempotency-Key': idempotencyKey }),
        }
        const payload: Record<string, unknown> = {
            account: request.account,
            action: request.action,
            query: request.query ?? {},
            body: request.body ?? null,
            file: request.file ?? null,
        }

        // 复用会话层的请求管线：65 秒超时、注入的 fetch 实现、包络与错误归一都只有一份
        const envelope = await this.deps.session.platformRequest('/wechat/proxy/invoke', {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
        })
        const meta = envelope.meta
        return {
            data: envelope.data,
            attempts: typeof meta['attempts'] === 'number' ? meta['attempts'] : 1,
            durationMs: typeof meta['durationMs'] === 'number' ? meta['durationMs'] : 0,
            isReplayed: meta['replayed'] === true,
            isBinary: meta['binary'] === true,
            requestId: envelope.requestId,
        }
    }

}

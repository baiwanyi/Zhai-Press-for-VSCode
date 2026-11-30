/**
 * 中转平台请求签名：为 A 类请求（换会话、续期）按云端 verifySignatureRequest 的规范化串签名。
 * 复用约定：仅依赖 node:crypto；规范化串为 `clientId\ntimestamp\nnonce\nsha256(rawBody)`，
 * 与云端 buildSignatureCanonical 逐字符一致，两端以同一组测试向量校验。
 * 关键约束：rawBody 必须是实际发送的字节串，签名后不得重新序列化（键序变化会让摘要飘）；
 * 时间戳是秒级整数，nonce 为 32 位十六进制且每次唯一。
 */
import { createHash, createHmac, randomBytes } from 'node:crypto'

/** 签名结果：四个头一一对应 */
export interface ProxySignature {
    readonly clientId: string
    readonly timestamp: string
    readonly nonce: string
    readonly signature: string
}

/** 计算请求体摘要：按原始字节算，不重新序列化 */
function sha256Hex(input: string): string {
    return createHash('sha256').update(input, 'utf8').digest('hex')
}

/** 拼接规范化串：与云端保持同一顺序与分隔符 */
function buildCanonical(clientId: string, timestamp: string, nonce: string, bodyDigest: string): string {
    return [clientId, timestamp, nonce, bodyDigest].join('\n')
}

/**
 * 计算一次签名。
 * @param now 显式传入当前时间，便于单测与调试复现；生产调用留空即可
 * @param fixedNonce 显式传入 nonce，仅用于单测对齐测试向量；生产调用必须留空以保证每次唯一
 */
export function signProxyRequest(
    clientId: string,
    clientSecret: string,
    rawBody: string,
    now: number = Date.now(),
    fixedNonce?: string,
): ProxySignature {
    const timestamp = Math.floor(now / 1000).toString()
    const nonce = fixedNonce ?? randomBytes(16).toString('hex')
    const canonical = buildCanonical(clientId, timestamp, nonce, sha256Hex(rawBody))
    const signature = createHmac('sha256', clientSecret).update(canonical, 'utf8').digest('hex')
    return { clientId, timestamp, nonce, signature }
}

/** 把签名结果转成请求头：头名大小写不敏感，这里统一用规范写法 */
export function toSignatureHeaders(signature: ProxySignature): Record<string, string> {
    return {
        'X-Wx-Client-Id': signature.clientId,
        'X-Wx-Timestamp': signature.timestamp,
        'X-Wx-Nonce': signature.nonce,
        'X-Wx-Signature': signature.signature,
    }
}

/**
 * 中转签名单测：规范化串拼接、秒级时间戳、nonce 唯一性、篡改检测与请求头映射。
 * 关键约束：签名覆盖原始字节摘要，任何字段变化都必须导致签名变化；
 * 与云端 signature.test.ts 使用同一组构造参数，保证两端逐字符一致。
 */
import { createHash, createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { signProxyRequest, toSignatureHeaders } from '@modules/cloudbase/deviceAuth/proxySigner'

const CLIENT_ID = 'dev-a1b2c3'
const CLIENT_SECRET = 'f1e2d3c4b5a69788796a5b4c3d2e1f00112233445566778899aabbccddeeff00'
const RAW_BODY = '{"account":"zhai-main","action":"draft.add","body":{"articles":[]}}'
const FIXED_NOW = 1764374400_000
const FIXED_NONCE = '9f2c8a1b4c5d6e7f8091a2b3c4d5e6f7'

/** 云端侧算法的等价实现，用于交叉校验 */
function signOnServerSide(clientId: string, timestamp: string, nonce: string, rawBody: string): string {
    const bodyDigest = createHash('sha256').update(rawBody, 'utf8').digest('hex')
    const canonical = [clientId, timestamp, nonce, bodyDigest].join('\n')
    return createHmac('sha256', CLIENT_SECRET).update(canonical, 'utf8').digest('hex')
}

describe('signProxyRequest', () => {
    it('时间戳为秒级整数', () => {
        const result = signProxyRequest(CLIENT_ID, CLIENT_SECRET, RAW_BODY, FIXED_NOW, FIXED_NONCE)
        expect(result.timestamp).toBe('1764374400')
        expect(/^\d{10}$/.test(result.timestamp)).toBe(true)
    })

    it('nonce 为 32 位十六进制', () => {
        const result = signProxyRequest(CLIENT_ID, CLIENT_SECRET, RAW_BODY)
        expect(result.nonce).toHaveLength(32)
        expect(/^[0-9a-f]{32}$/.test(result.nonce)).toBe(true)
    })

    it('连续两次生成的 nonce 不同', () => {
        const first = signProxyRequest(CLIENT_ID, CLIENT_SECRET, RAW_BODY)
        const second = signProxyRequest(CLIENT_ID, CLIENT_SECRET, RAW_BODY)
        expect(first.nonce).not.toBe(second.nonce)
        expect(first.signature).not.toBe(second.signature)
    })

    it('与云端算法逐字符一致', () => {
        const result = signProxyRequest(CLIENT_ID, CLIENT_SECRET, RAW_BODY, FIXED_NOW, FIXED_NONCE)
        const expected = signOnServerSide(CLIENT_ID, '1764374400', FIXED_NONCE, RAW_BODY)
        expect(result.signature).toBe(expected)
        expect(result.signature).toHaveLength(64)
    })

    it('相同输入重复签名结果稳定', () => {
        const first = signProxyRequest(CLIENT_ID, CLIENT_SECRET, RAW_BODY, FIXED_NOW, FIXED_NONCE)
        const second = signProxyRequest(CLIENT_ID, CLIENT_SECRET, RAW_BODY, FIXED_NOW, FIXED_NONCE)
        expect(first.signature).toBe(second.signature)
    })

    it('篡改 body 后签名变化', () => {
        const original = signProxyRequest(CLIENT_ID, CLIENT_SECRET, RAW_BODY, FIXED_NOW, FIXED_NONCE)
        const tampered = signProxyRequest(CLIENT_ID, CLIENT_SECRET, `${RAW_BODY} `, FIXED_NOW, FIXED_NONCE)
        expect(tampered.signature).not.toBe(original.signature)
    })

    it('篡改 clientId 后签名变化', () => {
        const original = signProxyRequest(CLIENT_ID, CLIENT_SECRET, RAW_BODY, FIXED_NOW, FIXED_NONCE)
        const tampered = signProxyRequest('dev-ffffff', CLIENT_SECRET, RAW_BODY, FIXED_NOW, FIXED_NONCE)
        expect(tampered.signature).not.toBe(original.signature)
    })

    it('密钥不同导致签名不同', () => {
        const original = signProxyRequest(CLIENT_ID, CLIENT_SECRET, RAW_BODY, FIXED_NOW, FIXED_NONCE)
        const other = signProxyRequest(CLIENT_ID, 'b'.repeat(64), RAW_BODY, FIXED_NOW, FIXED_NONCE)
        expect(other.signature).not.toBe(original.signature)
    })
})

describe('toSignatureHeaders', () => {
    it('映射为四个签名头', () => {
        const signature = signProxyRequest(CLIENT_ID, CLIENT_SECRET, RAW_BODY, FIXED_NOW, FIXED_NONCE)
        const headers = toSignatureHeaders(signature)
        expect(headers).toEqual({
            'X-Wx-Client-Id': CLIENT_ID,
            'X-Wx-Timestamp': '1764374400',
            'X-Wx-Nonce': FIXED_NONCE,
            'X-Wx-Signature': signature.signature,
        })
    })
})

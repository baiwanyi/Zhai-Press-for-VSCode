/**
 * 云开发信息客户端用例：覆盖设备凭据失效时清除本机凭据并广播绑定变化，避免卡片「重试」陷入死循环。
 * 复用约定：deviceAuthLayer 由替身接管，会话能力按 ProxySession 契约注入；错误用真实 ProxyClientError 构造。
 * 关键约束：只有凭据类错误（AUTH_INVALID / AUTH_REVOKED / CREDENTIAL_INVALID）才清凭据并广播，
 * 网络与配置类错误必须原样上抛，不能误清除本机绑定状态。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCloudbaseInfo } from '@modules/cloudbase/cloudbaseInfoClient'
import { ProxyClientError } from '@modules/cloudbase/deviceAuth/proxySession'

const { session, notifyMock } = vi.hoisted(() => ({
    session: {
        ensureSession: vi.fn(),
        clearCredentials: vi.fn(),
    },
    notifyMock: vi.fn(),
}))

vi.mock('../src/activation/deviceAuthLayer', () => ({
    getDeviceAuthSession: (): typeof session => session,
    notifyDeviceBindingChanged: notifyMock,
}))

beforeEach(() => {
    session.ensureSession.mockReset()
    session.clearCredentials.mockReset()
    notifyMock.mockReset()
})

describe('getCloudbaseInfo 凭据失效处理', () => {
    it('AUTH_INVALID 时清除本机凭据并广播，让卡片切到未配对态', async () => {
        session.ensureSession.mockRejectedValue(
            new ProxyClientError('AUTH_INVALID', '设备凭据无效，请重新配对', 401, false),
        )
        await expect(getCloudbaseInfo()).rejects.toThrow('设备凭据无效，请重新配对')
        expect(session.clearCredentials).toHaveBeenCalledTimes(1)
        expect(notifyMock).toHaveBeenCalledTimes(1)
    })

    it('CREDENTIAL_INVALID 与 AUTH_REVOKED 同样触发清理与广播', async () => {
        session.ensureSession
            .mockRejectedValueOnce(new ProxyClientError('CREDENTIAL_INVALID', '凭据密文无法解密', 500, false))
            .mockRejectedValueOnce(new ProxyClientError('AUTH_REVOKED', '设备已吊销', 401, false))
        await expect(getCloudbaseInfo()).rejects.toThrow('凭据密文无法解密')
        await expect(getCloudbaseInfo()).rejects.toThrow('设备已吊销')
        expect(session.clearCredentials).toHaveBeenCalledTimes(2)
        expect(notifyMock).toHaveBeenCalledTimes(2)
    })

    it('网络类错误不清除凭据、不广播', async () => {
        session.ensureSession.mockRejectedValue(
            new ProxyClientError('NETWORK_ERROR', '无法连接云开发服务器', 0, true),
        )
        await expect(getCloudbaseInfo()).rejects.toThrow('无法连接云开发服务器')
        expect(session.clearCredentials).not.toHaveBeenCalled()
        expect(notifyMock).not.toHaveBeenCalled()
    })
})

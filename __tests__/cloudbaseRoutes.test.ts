/**
 * 云开发设备绑定路由用例：覆盖六个已登记方法的分发、配对码/设备标识的入参守卫与未登记方法的拒绝。
 * 复用约定：DeviceBindingAccess 以 vi.fn 替身注入，断言只校验方法调用与方法名字面量，不触达真实会话。
 * 关键约束：配对码须为 8 位字母数字且设备名 1~40 字符，clientId 禁止路径分隔符；非法参数必须在路由层拦下，不得透传到宿主。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CloudbaseRoutes } from '@modules/cloudbase/cloudbaseRoutes'
import type { DeviceBindingAccess } from '@modules/cloudbase/deviceAccess'

const access = {
    status: vi.fn(),
    devices: vi.fn(),
    pair: vi.fn(),
    issuePairingCode: vi.fn(),
    revoke: vi.fn(),
    logout: vi.fn(),
} satisfies DeviceBindingAccess

const routes = new CloudbaseRoutes({ deviceBinding: access })

beforeEach(() => {
    for (const mock of Object.values(access)) {
        mock.mockReset()
    }
})

describe('CloudbaseRoutes', () => {
    it('只读方法按字面量分发到对应能力', async () => {
        await routes.handle('cloudbase/device/status', undefined)
        await routes.handle('cloudbase/device/devices', undefined)
        await routes.handle('cloudbase/device/issuePairingCode', undefined)
        await routes.handle('cloudbase/device/logout', undefined)

        expect(access.status).toHaveBeenCalledTimes(1)
        expect(access.devices).toHaveBeenCalledTimes(1)
        expect(access.issuePairingCode).toHaveBeenCalledTimes(1)
        expect(access.logout).toHaveBeenCalledTimes(1)
    })

    it('合法配对请求转大写配对码并裁剪设备名后下发', async () => {
        await routes.handle('cloudbase/device/pair', { pairingCode: ' ab12cd34 ', deviceName: '  笔记本  ' })

        expect(access.pair).toHaveBeenCalledWith({ pairingCode: 'AB12CD34', deviceName: '笔记本' })
    })

    it('非法配对参数被拒绝且不透传', async () => {
        const invalidPayloads = [
            { pairingCode: 'short', deviceName: '笔记本' },
            { pairingCode: 'ab12cd34', deviceName: '' },
            { pairingCode: 'ab12cd34', deviceName: 'x'.repeat(41) },
            null,
        ]
        for (const payload of invalidPayloads) {
            await expect(routes.handle('cloudbase/device/pair', payload)).rejects.toThrow('参数非法')
        }
        expect(access.pair).not.toHaveBeenCalled()
    })

    it('合法吊销请求下发 clientId，含路径分隔符的标识被拒绝', async () => {
        await routes.handle('cloudbase/device/revoke', { clientId: 'client_a-1' })
        expect(access.revoke).toHaveBeenCalledWith('client_a-1')

        await expect(routes.handle('cloudbase/device/revoke', { clientId: '../etc/passwd' })).rejects.toThrow('参数非法')
        expect(access.revoke).toHaveBeenCalledTimes(1)
    })

    it('未登记的方法一律抛错，避免方法名拼错时静默返回空', async () => {
        await expect(routes.handle('cloudbase/device/unknown', undefined)).rejects.toThrow('未知的云开发设备绑定协议方法')
        expect(access.status).not.toHaveBeenCalled()
    })
})

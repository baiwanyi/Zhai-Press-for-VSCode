// @vitest-environment jsdom
/**
 * 云开发设备弹窗用例：覆盖配对签发的调用顺序与大写收窄、吊销列表的 active 过滤与当前设备判定。
 * 复用约定：bridge.request 由替身按方法名回包，Toast 由替身接管以避免 sonner 副作用；
 * 弹窗实体与 radio 交互走 testing-library，异常路径以拒绝 Promise 注入。
 * 关键约束：配对码必须转大写后再提交；吊销当前设备必须把 isCurrent=true 回传父级，否则卡片状态不会切换为未配对。
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DevicesResult, PairingCodeIssued } from '@shared/types/cloudbaseDevice'
import { CreatePairingDialog } from '@webview/dashboard/cloudbase/CreatePairingDialog'
import { DeviceRevokeDialog } from '@webview/dashboard/cloudbase/DeviceRevokeDialog'

const { requestMock, successMock, errorMock } = vi.hoisted(() => ({
    requestMock: vi.fn(),
    successMock: vi.fn(),
    errorMock: vi.fn(),
}))

vi.mock('@shared/utils/bridge', () => ({ request: requestMock }))
vi.mock('@webview/components/Toast', () => ({
    toastSuccess: successMock,
    toastError: errorMock,
}))

afterEach(cleanup)

beforeEach(() => {
    requestMock.mockReset()
    successMock.mockReset()
    errorMock.mockReset()
})

function renderCreatePairing(onBound = vi.fn()): { onBound: typeof onBound } {
    render(
        <CreatePairingDialog open onOpenChange={vi.fn()} onBound={onBound} />,
    )
    return { onBound }
}

describe('CreatePairingDialog', () => {
    it('签发配对码后转大写提交绑定，并回读父级状态', async () => {
        const user = userEvent.setup()
        const issued: PairingCodeIssued = { code: 'ab12cd34', expiresAt: Date.now() + 60_000 }
        requestMock
            .mockResolvedValueOnce(issued)
            .mockResolvedValueOnce(undefined)
        const { onBound } = renderCreatePairing()

        await user.type(screen.getByPlaceholderText('例如：台式机 / 笔记本'), '  笔记本  ')
        await user.click(screen.getByRole('button', { name: '生成并绑定' }))

        await waitFor(() => {
            expect(onBound).toHaveBeenCalledTimes(1)
        })
        expect(requestMock).toHaveBeenNthCalledWith(1, 'cloudbase/device/issuePairingCode', undefined, expect.any(Number))
        expect(requestMock).toHaveBeenNthCalledWith(2, 'cloudbase/device/pair', {
            pairingCode: 'AB12CD34',
            deviceName: '笔记本',
        }, expect.any(Number))
        expect(successMock).toHaveBeenCalledTimes(1)
        expect(errorMock).not.toHaveBeenCalled()
    })

    it('设备名为空时确认按钮禁用，不发出任何请求', () => {
        renderCreatePairing()
        expect(screen.getByRole<HTMLButtonElement>('button', { name: '生成并绑定' }).disabled).toBe(true)
        expect(requestMock).not.toHaveBeenCalled()
    })

    it('签发或绑定失败时只提示错误，不回调父级', async () => {
        const user = userEvent.setup()
        requestMock.mockRejectedValueOnce(new Error('签发失败'))
        const { onBound } = renderCreatePairing()

        await user.type(screen.getByPlaceholderText('例如：台式机 / 笔记本'), '台式机')
        await user.click(screen.getByRole('button', { name: '生成并绑定' }))

        await waitFor(() => {
            expect(errorMock).toHaveBeenCalledTimes(1)
        })
        expect(onBound).not.toHaveBeenCalled()
    })
})

describe('DeviceRevokeDialog', () => {
    const DEVICES: DevicesResult = {
        currentClientId: 'client-a',
        devices: [
            { clientId: 'client-a', deviceName: '本机', status: 'active', activeSessions: 2, lastSeenAt: null, isCurrent: true },
            { clientId: 'client-b', deviceName: '家里', status: 'active', activeSessions: 0, lastSeenAt: null, isCurrent: false },
            { clientId: 'client-c', deviceName: '已吊销', status: 'revoked', activeSessions: 0, lastSeenAt: null, isCurrent: false },
        ],
    }

    it('只列出 active 设备，选中当前设备时回传 isCurrent=true', async () => {
        const user = userEvent.setup()
        requestMock.mockResolvedValueOnce(DEVICES).mockResolvedValueOnce(undefined)
        const onRevoked = vi.fn()
        render(
            <DeviceRevokeDialog open onOpenChange={vi.fn()} onRevoked={onRevoked} />,
        )

        await waitFor(() => {
            expect(screen.getByText(/本机（当前设备）/)).toBeDefined()
        })
        expect(screen.queryByText('已吊销')).toBeNull()
        await user.click(screen.getAllByRole('radio')[0]!)
        expect(screen.getByText(/吊销当前设备会使本机会话立即失效/)).toBeDefined()

        await user.click(screen.getByRole('button', { name: '吊销设备' }))

        await waitFor(() => {
            expect(onRevoked).toHaveBeenCalledWith(true)
        })
        expect(requestMock).toHaveBeenNthCalledWith(1, 'cloudbase/device/devices', undefined, expect.any(Number))
        expect(requestMock).toHaveBeenNthCalledWith(2, 'cloudbase/device/revoke', {
            clientId: 'client-a',
        }, expect.any(Number))
    })

    it('吊销非当前设备时回传 isCurrent=false', async () => {
        const user = userEvent.setup()
        requestMock.mockResolvedValueOnce(DEVICES).mockResolvedValueOnce(undefined)
        const onRevoked = vi.fn()
        render(
            <DeviceRevokeDialog open onOpenChange={vi.fn()} onRevoked={onRevoked} />,
        )

        await waitFor(() => {
            expect(screen.getByText('家里')).toBeDefined()
        })
        await user.click(screen.getAllByRole('radio')[1]!)
        await user.click(screen.getByRole('button', { name: '吊销设备' }))

        await waitFor(() => {
            expect(onRevoked).toHaveBeenCalledWith(false)
        })
        expect(screen.queryByText(/吊销当前设备会使本机会话立即失效/)).toBeNull()
    })
})

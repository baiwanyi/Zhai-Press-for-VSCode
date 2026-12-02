/**
 * 云开发设备吊销弹窗：列出本组设备并选择目标，确认后经 cloudbase/device 协议吊销，结果以 toast 反馈。
 * 复用约定：设备列表与吊销请求走 @shared/utils/bridge 的设备协议，选择控件取 @components/ui/radio-group，
 * 弹窗骨架取 @webview/components/Dialog，错误提示统一走 @shared/utils/error。
 * 关键约束：吊销当前设备会立即使本机会话失效，选中时给出明确警示；本组件不刷新宿主状态，成功后回调父级处理。
 */
'use client'

import { cn } from 'cn'
import { useCallback, useEffect, useState } from 'react'
import { Label } from '@components/ui/label'
import { RadioGroup, RadioGroupItem } from '@components/ui/radio-group'
import type { DeviceSummary, DevicesResult } from '@shared/types/cloudbaseDevice'
import { CLOUDBASE_DEVICE_METHODS } from '@shared/types/cloudbaseDeviceMethods'
import { request } from '@shared/utils/bridge'
import { Dialog } from '@webview/components/Dialog'
import { toastError, toastSuccess } from '@webview/components/Toast'
import { useIsMounted } from '@webview/hooks/useIsMounted'
import type { JSX } from 'react'

/** 请求超时：与设备会话请求保持一致 */
const REQUEST_TIMEOUT_MS = 65_000

interface DeviceRevokeDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    /** 吊销成功后的回调：参数为是否吊销了当前设备 */
    onRevoked: (isCurrent: boolean) => void
}

export function DeviceRevokeDialog({ open, onOpenChange, onRevoked }: DeviceRevokeDialogProps): JSX.Element {
    const [devices, setDevices] = useState<readonly DeviceSummary[]>([])
    const [selectedClientId, setSelectedClientId] = useState('')
    const [isLoading, setIsLoading] = useState(false)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const isMountedRef = useIsMounted()

    useEffect(() => {
        if (!open) return
        const load = async (): Promise<void> => {
            setIsLoading(true)
            setSelectedClientId('')
            try {
                const result = await request<DevicesResult>(
                    CLOUDBASE_DEVICE_METHODS.devices,
                    undefined,
                    REQUEST_TIMEOUT_MS,
                )
                setDevices(result.devices.filter((device) => device.status === 'active'))
            } catch (cause) {
                if (!isMountedRef.current) return
                setDevices([])
                toastError(cause)
            } finally {
                if (isMountedRef.current) setIsLoading(false)
            }
        }
        void load()
    }, [isMountedRef, open])

    const handleConfirm = useCallback(async (): Promise<void> => {
        if (selectedClientId.length === 0) return
        const isCurrentDevice = devices.some((device) => device.clientId === selectedClientId && device.isCurrent)
        setIsSubmitting(true)
        try {
            await request(CLOUDBASE_DEVICE_METHODS.revoke, { clientId: selectedClientId }, REQUEST_TIMEOUT_MS)
            toastSuccess(isCurrentDevice ? '当前设备已吊销，请重新配对' : '设备已吊销')
            onOpenChange(false)
            onRevoked(isCurrentDevice)
        } catch (cause) {
            toastError(cause)
        } finally {
            setIsSubmitting(false)
        }
    }, [devices, onOpenChange, onRevoked, selectedClientId])

    const isCurrentSelected = devices.some((device) => device.clientId === selectedClientId && device.isCurrent)

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title="吊销设备"
            description="选择要吊销的设备，吊销后该设备的全部会话立即失效。"
            confirmLabel="吊销设备"
            confirmType="destructive"
            isLoading={isSubmitting}
            isDisabled={isLoading || selectedClientId.length === 0}
            onConfirm={handleConfirm}
        >
            {isLoading ? (
                <p className="text-muted-foreground text-sm">正在加载设备列表…</p>
            ) : devices.length === 0 ? (
                <p className="text-muted-foreground text-sm">暂无可吊销的设备</p>
            ) : (
                <div className="flex flex-col gap-2">
                    <RadioGroup value={selectedClientId} className="gap-1" onValueChange={setSelectedClientId}>
                        {devices.map((device) => (
                            <Label
                                key={device.clientId}
                                className={cn(
                                    'flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1.5',
                                    selectedClientId === device.clientId ? 'bg-secondary' : 'hover:bg-muted/60',
                                )}
                            >
                                <RadioGroupItem value={device.clientId} className="mt-0.5" />
                                <span className="min-w-0 flex-1">
                                    <span className="block">
                                        {device.deviceName}
                                        {device.isCurrent ? '（当前设备）' : ''}
                                    </span>
                                    <span className="block text-muted-foreground text-xs leading-4">
                                        {device.clientId} · {device.activeSessions} 个活跃会话
                                    </span>
                                </span>
                            </Label>
                        ))}
                    </RadioGroup>
                    {isCurrentSelected && (
                        <p className="text-destructive text-xs">
                            吊销当前设备会使本机会话立即失效，需要重新配对后才能继续操作。
                        </p>
                    )}
                </div>
            )}
        </Dialog>
    )
}

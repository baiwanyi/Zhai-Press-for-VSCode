/**
 * 生成配对码并绑定弹窗：页面内一次确认完成隐私告知、签发配对码与设备绑定。
 * 复用约定：签发与绑定分别走 @shared/utils/bridge 的 cloudbase/device/issuePairingCode 与 pair 协议，
 * 输入状态取 useTrimmedInput，弹窗骨架取 @webview/components/Dialog，结果以 toast 反馈。
 * 关键约束：配对码一次性且不落日志、不外显，签发后立即用于绑定；
 * 绑定成功后回调父级重读状态，本组件不自行刷新卡片。
 */
'use client'

import { useCallback, useState } from 'react'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@components/ui/field'
import { Input } from '@components/ui/input'
import type { PairingCodeIssued } from '@shared/types/cloudbaseDevice'
import { DEVICE_NAME_MAX, PRIVACY_NOTICE } from '@shared/types/cloudbaseDevice'
import { CLOUDBASE_DEVICE_METHODS } from '@shared/types/cloudbaseDeviceMethods'
import { request } from '@shared/utils/bridge'
import { Dialog } from '@webview/components/Dialog'
import { toastError, toastSuccess } from '@webview/components/Toast'
import { useTrimmedInput } from '@webview/hooks/useTrimmedInput'
import type { JSX } from 'react'

/** 请求超时：与设备会话请求保持一致 */
const REQUEST_TIMEOUT_MS = 65_000

interface CreatePairingDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    /** 绑定成功后的回调：由父级重读配对状态 */
    onBound: () => void
}

export function CreatePairingDialog({ open, onOpenChange, onBound }: CreatePairingDialogProps): JSX.Element {
    const [isSubmitting, setIsSubmitting] = useState(false)
    const deviceName = useTrimmedInput()

    const handleConfirm = useCallback(async (): Promise<void> => {
        if (deviceName.isBlank || deviceName.trimmedValue.length > DEVICE_NAME_MAX) return
        setIsSubmitting(true)
        try {
            const issued = await request<PairingCodeIssued>(
                CLOUDBASE_DEVICE_METHODS.issuePairingCode,
                undefined,
                REQUEST_TIMEOUT_MS,
            )
            await request(
                CLOUDBASE_DEVICE_METHODS.pair,
                {
                    pairingCode: issued.code.trim().toUpperCase(),
                    deviceName: deviceName.trimmedValue,
                },
                REQUEST_TIMEOUT_MS,
            )
            toastSuccess('设备已绑定：账号同步与业务调用现在可用')
            onOpenChange(false)
            onBound()
        } catch (cause) {
            toastError(cause)
        } finally {
            setIsSubmitting(false)
        }
    }, [deviceName.isBlank, deviceName.trimmedValue, onBound, onOpenChange])

    return (
        <Dialog
            open={open}
            onOpenChange={onOpenChange}
            title="生成配对码并绑定"
            description="阅读以下说明并填写设备名，点击一次即可完成配对与绑定"
            confirmLabel="生成并绑定"
            isLoading={isSubmitting}
            isDisabled={deviceName.isBlank || deviceName.trimmedValue.length > DEVICE_NAME_MAX}
            onConfirm={handleConfirm}
        >
            <FieldGroup>
                <Field>
                    <FieldLabel>隐私说明</FieldLabel>
                    <div className="whitespace-pre-line text-xs text-muted-foreground">{PRIVACY_NOTICE}</div>
                </Field>
                <Field>
                    <FieldLabel htmlFor="create-pairing-device-name">设备名</FieldLabel>
                    <Input
                        id="create-pairing-device-name"
                        value={deviceName.value}
                        maxLength={DEVICE_NAME_MAX}
                        placeholder="例如：台式机 / 笔记本"
                        autoComplete="off"
                        spellCheck={false}
                        disabled={isSubmitting}
                        onChange={(event) => deviceName.setValue(event.target.value)}
                    />
                    <FieldDescription>设备名用于在设备列表里辨识，吊销时可据此确认目标。</FieldDescription>
                </Field>
            </FieldGroup>
        </Dialog>
    )
}

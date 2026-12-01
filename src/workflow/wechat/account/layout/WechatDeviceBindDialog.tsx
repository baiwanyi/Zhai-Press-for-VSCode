/**
 * 设备绑定弹窗：输入一次性配对码与设备名，提交后由宿主换取设备凭据。
 * 复用约定：骨架取 Dialog，单行字段取 @components/ui/input，输入状态取 useTrimmedInput；
 * 配对与凭据保存全部在宿主侧完成，本组件只收集两个字符串。
 * 关键约束：客户端不采集也不回传任何密钥——配对码是一次性凭证，提交后即失效；
 * 两项都必填，设备名为空会让设备列表无法辨识，故一并校验。
 */
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@components/ui/field'
import { Input } from '@components/ui/input'
import { Dialog } from '@webview/components/Dialog'
import { useTrimmedInput } from '@webview/hooks/useTrimmedInput'
import type { JSX } from 'react'

interface WechatDeviceBindDialogProps {
    open: boolean
    isSubmitting: boolean
    onOpenChange: (open: boolean) => void
    onSubmit: (input: { pairingCode: string; deviceName: string }) => Promise<boolean>
}

export function WechatDeviceBindDialog({
    open,
    isSubmitting,
    onOpenChange,
    onSubmit,
}: WechatDeviceBindDialogProps): JSX.Element {
    const pairingCode = useTrimmedInput()
    const deviceName = useTrimmedInput()
    const isDisabled = pairingCode.isBlank || deviceName.isBlank

    const handleSubmit = (): void => {
        if (isDisabled) {
            return
        }
        void onSubmit({ pairingCode: pairingCode.value, deviceName: deviceName.value })
    }

    return (
        <Dialog size="full"
            open={open}
            title="绑定设备"
            description="配对码由运维在平台侧生成，一次性使用；绑定后本机才能发起公众号业务请求。"
            confirmLabel="绑定"
            isLoading={isSubmitting}
            isDisabled={isDisabled}
            onOpenChange={onOpenChange}
            onConfirm={handleSubmit}
        >
            <FieldGroup>
                <Field>
                    <FieldLabel htmlFor="wechat-pairing-code">配对码</FieldLabel>
                    <Input
                        id="wechat-pairing-code"
                        value={pairingCode.value}
                        placeholder="8 位一次性配对码"
                        autoComplete="off"
                        spellCheck={false}
                        disabled={isSubmitting}
                        onChange={(event) => pairingCode.setValue(event.target.value)}
                    />
                    <FieldDescription>配对码只在本机用于换取设备凭据，不会写入日志或诊断包。</FieldDescription>
                </Field>
                <Field>
                    <FieldLabel htmlFor="wechat-device-name">设备名</FieldLabel>
                    <Input
                        id="wechat-device-name"
                        value={deviceName.value}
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

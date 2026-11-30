/**
 * 密钥设置弹窗：只维护 AppID 与 AppSecret，账号资料在独立的账号设置弹窗里。
 * 复用约定：骨架取 Dialog，单行字段取 @components/ui/input，密钥取 @components/ui/textarea，
 * 状态取 useTrimmedInput；提交后由宿主立即鉴权，结果通过列表状态与 toast 回显。
 * 关键约束：AppSecret 由中转平台云端保存，本机留空即可正常鉴权，因此不设必填校验；
 * 留空时占位文案给出「已存尾号」或「可留空」提示，避免用户以为必须填写；
 * 密钥用多行输入框承载（便于核对与整段粘贴），因此输入期间是明文可读的，文案里要提醒；
 * 密钥只写入系统级加密存储，列表与日志只显示尾号；
 * 表单重置由页面在每次打开时更换组件 key 完成，本组件不在 effect 中写状态。
 */
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@components/ui/field'
import { Input } from '@components/ui/input'
import { Textarea } from '@components/ui/textarea'
import type { WechatAccountSummary } from '@shared/types/wechat'
import { Dialog } from '@webview/components/Dialog'
import { useTrimmedInput } from '@webview/hooks/useTrimmedInput'
import type { WechatAccountCredentialsInput } from '../hooks/useWechatAccounts'
import type { JSX } from 'react'

interface WechatAccountSecretDialogProps {
    open: boolean
    account: WechatAccountSummary
    isSubmitting: boolean
    onOpenChange: (open: boolean) => void
    onSubmit: (input: Omit<WechatAccountCredentialsInput, 'id'>) => Promise<boolean>
}

export function WechatAccountSecretDialog({
    open,
    account,
    isSubmitting,
    onOpenChange,
    onSubmit,
}: WechatAccountSecretDialogProps): JSX.Element {
    const appId = useTrimmedInput(account.appId)
    const appSecret = useTrimmedInput()
    // 凭证由中转平台持有：AppSecret 不再必填，只有 AppID 是保存与鉴权的前提
    const isDisabled = appId.isBlank

    const handleSubmit = (): void => {
        if (isDisabled) {
            return
        }
        void onSubmit({ appId: appId.value, appSecret: appSecret.value })
    }

    return (
        <Dialog size="full"
            open={open}
            title="密钥设置"
            description="填写公众号后台「设置与开发 → 基本配置」里的 AppID；AppSecret 由中转平台云端保存，本机可留空。"
            confirmLabel="保存并验证"
            isLoading={isSubmitting}
            isDisabled={isDisabled}
            onOpenChange={onOpenChange}
            onConfirm={handleSubmit}
        >
            <FieldGroup>
                <Field>
                    <FieldLabel htmlFor="wechat-account-appid">AppID</FieldLabel>
                    <Input
                        id="wechat-account-appid"
                        value={appId.value}
                        placeholder="wx 开头的开发者 ID"
                        autoComplete="off"
                        spellCheck={false}
                        disabled={isSubmitting}
                        onChange={(event) => appId.setValue(event.target.value)}
                    />
                    <FieldDescription>
                        非敏感信息，会显示在账号列表里；改它会让旧 Token 失效并重新鉴权。
                    </FieldDescription>
                </Field>
                <Field>
                    <FieldLabel htmlFor="wechat-account-secret">AppSecret</FieldLabel>
                    <Textarea
                        id="wechat-account-secret"
                        value={appSecret.value}
                        rows={3}
                        placeholder={
                            account.hasSecret
                                ? `留空沿用已存密钥 ${account.secretHint ?? ''}`.trim()
                                : '可留空：密钥已托管在中转平台'
                        }
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono text-xs"
                        disabled={isSubmitting}
                        onChange={(event) => appSecret.setValue(event.target.value)}
                    />
                    <FieldDescription>
                        公众号 AppSecret 已由中转平台云端保存，本机无需填写；此处仅在需要兼容旧流程时填写，
                        会写入系统级加密存储、不进数据库，列表与日志只显示尾号。未配置 AppID 时无法新建图文。
                    </FieldDescription>
                </Field>
            </FieldGroup>
        </Dialog>
    )
}

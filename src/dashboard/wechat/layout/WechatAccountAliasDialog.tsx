/**
 * 账号别名弹窗：只维护云端账号别名（AppID），账号资料在独立的账号设置弹窗里。
 * 复用约定：骨架取 Dialog，单行字段取 @components/ui/input，状态取 useTrimmedInput；
 * 提交后由宿主立即鉴权并同步至云开发服务器，结果通过列表状态与 toast 回显。
 * 关键约束：客户端不采集任何密钥——AppSecret 由云开发服务器云端持有，本弹窗没有密钥字段；
 * 别名必填（未配置别名时无法新建图文）；同步状态只展示宿主落库结果，不在前端推断。
 */
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@components/ui/field'
import { Input } from '@components/ui/input'
import { WECHAT_ACCOUNT_SYNC_LABELS, type WechatAccountSummary } from '@shared/types/wechat'
import { Dialog } from '@webview/components/Dialog'
import { useTrimmedInput } from '@webview/hooks/useTrimmedInput'
import type { WechatAccountCredentialsInput } from '../hooks/useWechatAccounts'
import type { JSX } from 'react'

interface WechatAccountAliasDialogProps {
    open: boolean
    account: WechatAccountSummary
    isSubmitting: boolean
    onOpenChange: (open: boolean) => void
    onSubmit: (input: Omit<WechatAccountCredentialsInput, 'id'>) => Promise<boolean>
}

export function WechatAccountAliasDialog({
    open,
    account,
    isSubmitting,
    onOpenChange,
    onSubmit,
}: WechatAccountAliasDialogProps): JSX.Element {
    const appId = useTrimmedInput(account.appId)
    // 别名为空就没有可同步的对象，也会阻断新建图文，因此设为必填
    const isDisabled = appId.isBlank

    const handleSubmit = (): void => {
        if (isDisabled) {
            return
        }
        void onSubmit({ appId: appId.value })
    }

    return (
        <Dialog size="full"
            open={open}
            title="账号别名"
            description="填写公众号后台「设置与开发 → 基本配置」里的 AppID；AppSecret 由云开发服务器云端保存，本机不采集。"
            confirmLabel="保存并同步"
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
                        非敏感信息，会显示在账号列表里；改它会让旧 Token 失效并重新鉴权与同步。
                    </FieldDescription>
                </Field>
                <Field>
                    <FieldLabel htmlFor="wechat-account-sync">平台同步状态</FieldLabel>
                    <Input
                        id="wechat-account-sync"
                        value={WECHAT_ACCOUNT_SYNC_LABELS[account.syncStatus]}
                        readOnly
                        disabled
                    />
                    <FieldDescription>
                        {account.syncHint ?? '保存后自动同步至云开发服务器；同步失败的账号不可作为可用账号调用。'}
                    </FieldDescription>
                </Field>
            </FieldGroup>
        </Dialog>
    )
}

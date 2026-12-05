/**
 * 公众号账号弹窗：一次填写账号资料与云端凭据，创建与更新共用同一份表单。
 * 复用约定：骨架取 Dialog，账号类型取 SegmentedRail 与 shared 枚举文案，文本状态取 useTrimmedInput，
 * 提交载荷取 useWechatAccounts 的 WechatAccountFormInput，由宿主完成本地落库与云端凭据写入。
 * 关键约束：AppID 与 AppSecret 只在此处采集一次，提交后即丢弃，不在本地库或摘要中留存；
 * 编辑态 AppSecret 留空表示沿用云端已存密钥，AppID 回填但不回显密钥；
 * AppSecret 输入框为密码态且禁止自动填充，避免密钥进入浏览器或编辑器历史记录。
 */
import { useState } from 'react'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@components/ui/field'
import { Input } from '@components/ui/input'
import {
    readWechatAccountType,
    WECHAT_ACCOUNT_NAME_MAX,
    WECHAT_ACCOUNT_TYPE_LABELS,
    WECHAT_ACCOUNT_TYPES,
    WECHAT_APP_ID_MAX,
    WECHAT_APP_SECRET_MAX,
    WECHAT_APP_SECRET_MIN,
    WECHAT_ARTICLE_AUTHOR_MAX,
    type WechatAccountSummary,
    type WechatAccountType,
} from '@shared/types/wechat'
import { Dialog } from '@webview/components/Dialog'
import { SegmentedRail } from '@webview/components/SegmentedRail'
import type { WechatAccountFormInput } from '@webview/dashboard/wechat/hooks/useWechatAccounts'
import { useTrimmedInput } from '@webview/hooks/useTrimmedInput'
import type { JSX } from 'react'

interface WechatAccountDialogProps {
    open: boolean
    /** 编辑目标：null 表示新建 */
    account: WechatAccountSummary | null
    isSubmitting: boolean
    onOpenChange: (open: boolean) => void
    onSubmit: (input: WechatAccountFormInput) => Promise<boolean>
}

export function WechatAccountDialog({
    open,
    account,
    isSubmitting,
    onOpenChange,
    onSubmit,
}: WechatAccountDialogProps): JSX.Element {
    const isEditing = account !== null
    const name = useTrimmedInput(account?.name ?? '')
    const defaultAuthor = useTrimmedInput(account?.defaultAuthor ?? '')
    const appId = useTrimmedInput(account?.appId ?? '')
    // 凭据不回填：编辑态留空表示沿用云端已存密钥
    const [appSecret, setAppSecret] = useState('')
    const [accountType, setAccountType] = useState<WechatAccountType>(() => readWechatAccountType(account?.accountType))

    const isDisabled =
        name.isBlank ||
        (!isEditing && (appId.isBlank || appSecret.length === 0)) ||
        (appSecret.length > 0 && appSecret.length < WECHAT_APP_SECRET_MIN)

    const handleSubmit = (): void => {
        if (isDisabled) {
            return
        }
        void onSubmit({
            name: name.value,
            accountType,
            defaultAuthor: defaultAuthor.value,
            appId: appId.value,
            appSecret,
        })
    }

    return (
        <Dialog size="full"
            open={open}
            title={isEditing ? '账号设置' : '添加公众号'}
            description={
                isEditing
                    ? 'AppID 可修改；AppSecret 留空表示沿用云端已存密钥，填写后将重新加密保存并换取 access_token。'
                    : '填写公众号后台「设置与开发 → 基本配置」里的 AppID 与 AppSecret，保存后由云端加密存储并换取 access_token。'
            }
            confirmLabel={isEditing ? '保存' : '创建账号'}
            isLoading={isSubmitting}
            isDisabled={isDisabled}
            onOpenChange={onOpenChange}
            onConfirm={handleSubmit}
        >
            <FieldGroup>
                <Field>
                    <FieldLabel htmlFor="wechat-account-name">账号名称</FieldLabel>
                    <Input
                        id="wechat-account-name"
                        value={name.value}
                        maxLength={WECHAT_ACCOUNT_NAME_MAX}
                        placeholder="例如：宅写作笔记"
                        disabled={isSubmitting}
                        onChange={(event) => name.setValue(event.target.value)}
                    />
                    <FieldDescription>只在本机展示，微信没有公开接口可以拉取公众号名称。</FieldDescription>
                </Field>
                <Field>
                    <FieldLabel>账号类型</FieldLabel>
                    <SegmentedRail
                        items={WECHAT_ACCOUNT_TYPES.map((item) => ({
                            value: item,
                            label: WECHAT_ACCOUNT_TYPE_LABELS[item],
                        }))}
                        value={accountType}
                        onChange={(value) => setAccountType(readWechatAccountType(value))}
                        label="账号类型"
                        variant="outline"
                        size="lg"
                        isDisabled={isSubmitting}
                    />
                    <FieldDescription>类型决定群发频率：订阅号一天一次，服务号一月四次。</FieldDescription>
                </Field>
                <Field>
                    <FieldLabel htmlFor="wechat-account-author">默认作者</FieldLabel>
                    <Input
                        id="wechat-account-author"
                        value={defaultAuthor.value}
                        maxLength={WECHAT_ARTICLE_AUTHOR_MAX}
                        placeholder="可留空，等同于文章作者留空"
                        disabled={isSubmitting}
                        onChange={(event) => defaultAuthor.setValue(event.target.value)}
                    />
                    <FieldDescription>
                        {`最多 ${String(WECHAT_ARTICLE_AUTHOR_MAX)} 字；新建文章设置时会带出这个作者，可按篇改写。`}
                    </FieldDescription>
                </Field>
                <Field>
                    <FieldLabel htmlFor="wechat-account-appid">AppID</FieldLabel>
                    <Input
                        id="wechat-account-appid"
                        value={appId.value}
                        maxLength={WECHAT_APP_ID_MAX}
                        placeholder="wx 开头的开发者 ID"
                        autoComplete="off"
                        spellCheck={false}
                        disabled={isSubmitting}
                        onChange={(event) => appId.setValue(event.target.value)}
                    />
                    <FieldDescription>公众号后台的基本配置页可查；作为云端账号别名，修改后需重新填写 AppSecret。</FieldDescription>
                </Field>
                <Field>
                    <FieldLabel htmlFor="wechat-account-secret">AppSecret</FieldLabel>
                    <Input
                        id="wechat-account-secret"
                        type="password"
                        value={appSecret}
                        maxLength={WECHAT_APP_SECRET_MAX}
                        placeholder={isEditing ? '留空表示沿用云端已存密钥' : '公众号后台的开发者密码'}
                        autoComplete="off"
                        spellCheck={false}
                        disabled={isSubmitting}
                        onChange={(event) => setAppSecret(event.target.value)}
                    />
                    <FieldDescription>
                        仅提交一次，云端以 AES-256-GCM 加密保存到 NoSQL，换取 access_token 后不回显明文。
                    </FieldDescription>
                </Field>
            </FieldGroup>
        </Dialog>
    )
}

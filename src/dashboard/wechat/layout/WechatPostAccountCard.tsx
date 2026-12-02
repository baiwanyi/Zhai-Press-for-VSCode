/**
 * 公众号信息卡：图文列表顶部的当前账号概览，可在此填写账号别名并提交到云开发服务器、切换其它公众号。
 * 复用约定：骨架取 @components/ui/card，账号别名输入取 useTrimmedInput，切换下拉取 @components/ui/select，
 * 其余账号动作走 @components/ui/dropdown-menu；状态文案与徽标口径取 ../utils 与 shared/types/wechat。
 * 关键约束：别名提交由宿主完成鉴权与同步，本组件不接触任何密钥；
 * 切换账号只回传目标 id，由路由外壳重挂载页面，不在这里保存列表或覆盖当前账号快照。
 */
import { ExternalLink, MoreHorizontal, QrCode, RefreshCw, Settings2, Trash2 } from 'lucide-react'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@components/ui/dropdown-menu'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { WechatAccountSummary } from '@shared/types/wechat'
import { WECHAT_ACCOUNT_SYNC_LABELS } from '@shared/types/wechat'
import { Button } from '@webview/components/Button'
import { useTrimmedInput } from '@webview/hooks/useTrimmedInput'
import type { JSX } from 'react'
import { formatAccountMeta, formatAccountStatusHint, WECHAT_STATUS_LABELS } from '../utils'

interface WechatPostAccountCardProps {
    account: WechatAccountSummary
    /** 可切换的账号全集：由页面注入，卡片不自行请求 */
    accounts: WechatAccountSummary[]
    /** 账号写操作进行中：禁用别名提交与菜单 */
    isAccountBusy: boolean
    /** 切换公众号：由路由外壳重挂载目标账号页 */
    onSelectAccount: (accountId: string) => void
    /** 保存账号别名：宿主写入后立即鉴权并同步至云开发服务器 */
    onSaveAlias: (input: { appId: string }) => Promise<boolean>
    /** 手动重试同步：同步失败或未同步时可用 */
    onSync: () => void
    onTest: () => void
    onShowQrcode: () => void
    onOpenBackend: () => void
    onEdit: () => void
    onRemove: () => void
}

export function WechatPostAccountCard({
    account,
    accounts,
    isAccountBusy,
    onSelectAccount,
    onSaveAlias,
    onSync,
    onTest,
    onShowQrcode,
    onOpenBackend,
    onEdit,
    onRemove,
}: WechatPostAccountCardProps): JSX.Element {
    const appId = useTrimmedInput(account.appId)
    const isConnected = account.status === 'connected'
    const isSyncBroken = account.syncStatus === 'failed' || account.syncStatus === 'unsynced'
    const statusText = isConnected
        ? formatAccountMeta(account)
        : `${WECHAT_STATUS_LABELS[account.status]} · ${formatAccountStatusHint(account)}`
    const canSubmitAlias = appId.value !== account.appId.trim() && !appId.isBlank && !isAccountBusy

    const handleSubmit = (): void => {
        if (!canSubmitAlias) {
            return
        }
        void onSaveAlias({ appId: appId.value })
    }

    return (
        <Card size="sm" className="shrink-0">
            <CardHeader>
                <CardTitle>{account.name}</CardTitle>
                <CardDescription>{statusText}</CardDescription>
                <CardAction className="flex items-center gap-1">
                    <Select
                        value={account.id}
                        onValueChange={(value) => onSelectAccount(value)}
                    >
                        <SelectTrigger size="sm" aria-label="切换公众号" className="min-w-32">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {accounts.map((item) => (
                                <SelectItem key={item.id} value={item.id}>
                                    {item.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                size="icon"
                                variant="ghost"
                                aria-label="账号操作"
                                tooltip="账号操作"
                                disabled={isAccountBusy}
                            >
                                <MoreHorizontal />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem disabled={isAccountBusy || !isConnected} onSelect={onTest}>
                                <RefreshCw />
                                重新验证连接
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={isAccountBusy || account.appId.length === 0} onSelect={onSync}>
                                <RefreshCw />
                                重试同步
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={isAccountBusy} onSelect={onShowQrcode}>
                                <QrCode />
                                关注二维码
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={isAccountBusy} onSelect={onEdit}>
                                <Settings2 />
                                账号设置
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={isAccountBusy} onSelect={onOpenBackend}>
                                <ExternalLink />
                                打开公众号后台
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" disabled={isAccountBusy} onSelect={onRemove}>
                                <Trash2 />
                                删除账号
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
                <div className="flex items-end gap-2">
                    <Input
                        value={appId.value}
                        placeholder="填写公众号后台的 AppID（账号别名）"
                        aria-label="账号别名（AppID）"
                        autoComplete="off"
                        spellCheck={false}
                        disabled={isAccountBusy}
                        onChange={(event) => appId.setValue(event.target.value)}
                    />
                    <Button
                        variant="primary"
                        isLoading={isAccountBusy}
                        disabled={!canSubmitAlias}
                        onClick={handleSubmit}
                    >
                        保存并同步
                    </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                    {isSyncBroken && account.syncHint !== undefined
                        ? account.syncHint
                        : `平台同步：${WECHAT_ACCOUNT_SYNC_LABELS[account.syncStatus]} · 密钥由云开发服务器云端保存，本机不采集`}
                </p>
            </CardContent>
        </Card>
    )
}

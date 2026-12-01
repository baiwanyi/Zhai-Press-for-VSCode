/**
 * 公众号账号条目：一行呈现头像占位、账号名、类型与认证徽标、元信息或错误提示，
 * 动作区给出当前标记、状态色点与账号操作菜单。
 * 复用 @components/ui 的 item 槽位与 badge 徽标，账号菜单取 layout/WechatAccountMenu（与账号页页脚共用），
 * 元信息与状态口径取 wechat/utils。
 * 关键约束：整行可点（键盘 Enter/Space 同样进入）账号页，行内菜单与按钮必须阻止冒泡，
 * 否则点菜单会顺带跳页；键盘事件只响应焦点在行本身时，避免误触行内按钮；
 * 名称超长时由内层 span 承载 truncate（ItemTitle 自身只裁切、不出现省略号），动作区 shrink-0 不参与压缩；
 * 条目显式 flex-nowrap，窄侧栏遇到长名称时不把头像与动作区挤成两行。
 */
import { ChevronRight } from 'lucide-react'
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@components/ui/item'
import type { WechatAccountSummary } from '@shared/types/wechat'
import { Badge } from '@webview/blocks/Badge'
import { WechatAccountMenu } from './WechatAccountMenu'
import type { JSX, KeyboardEvent } from 'react'
import {
    formatAccountMeta,
    formatAccountStatusHint,
    formatAccountType,
    readAccountInitial,
    WECHAT_STATUS_DOT_CLASS,
    WECHAT_STATUS_LABELS,
} from '../utils'

interface WechatAccountItemProps {
    account: WechatAccountSummary
    /** 是否为当前账号：列表据此显示「当前」徽标 */
    isCurrent: boolean
    /** 该行是否正在重新鉴权：只禁用本行菜单 */
    isTesting: boolean
    onOpen: (id: string) => void
    onEdit: (account: WechatAccountSummary) => void
    /** 打开密钥设置：AppID 与 AppSecret 单独维护 */
    onEditCredentials: (account: WechatAccountSummary) => void
    onTest: (id: string) => void
    /** 重试同步：同步失败与未同步的账号需要，成功后徽标随重拉更新 */
    onSync: (id: string) => void
    /** 打开关注二维码：弹窗由列表页持有 */
    onShowQrcode: (account: WechatAccountSummary) => void
    /** 打开公众号后台：由行内账号菜单触发 */
    onOpenBackend: () => void
    onRemove: (account: WechatAccountSummary) => void
}

export function WechatAccountItem({
    account,
    isCurrent,
    isTesting,
    onOpen,
    onEdit,
    onEditCredentials,
    onTest,
    onSync,
    onShowQrcode,
    onOpenBackend,
    onRemove,
}: WechatAccountItemProps): JSX.Element {
    const isAbnormal = account.status !== 'connected'
    const isSyncBroken = account.syncStatus === 'failed' || account.syncStatus === 'unsynced'
    // 连接异常优先说明，其次是同步失败原因，最后才是常规元信息：一行只能给最该先处理的事
    const description = isAbnormal
        ? formatAccountStatusHint(account)
        : isSyncBroken && account.syncHint !== undefined
            ? account.syncHint
            : formatAccountMeta(account)
    /** 整行的键盘入口：只响应焦点落在行本身的按键，避免行内菜单的 Space/Enter 被误判为进入账号页 */
    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.target !== event.currentTarget) {
            return
        }
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onOpen(account.id)
        }
    }

    return (
        <Item
            variant="outline"
            role="button"
            tabIndex={0}
            className="cursor-pointer flex-nowrap hover:bg-muted"
            aria-label={`进入公众号 ${account.name}`}
            onClick={() => onOpen(account.id)}
            onKeyDown={handleKeyDown}
        >
            <ItemMedia>
                <span
                    aria-hidden
                    className="flex size-9 items-center justify-center rounded-full bg-muted text-sm font-medium text-muted-foreground"
                >
                    {readAccountInitial(account.name)}
                </span>
            </ItemMedia>
            <ItemContent className="min-w-0">
                <ItemTitle className="w-full items-center gap-1">
                    <span className="block min-w-0 flex-1 truncate">{account.name}</span>
                    <Badge variant="outline" className="shrink-0">
                        {formatAccountType(account)}
                    </Badge>
                    {account.verified && (
                        <Badge variant="secondary" className="shrink-0">
                            认证
                        </Badge>
                    )}
                    {account.syncStatus === 'failed' && (
                        <Badge variant="outline" className="shrink-0 text-destructive">
                            同步失败
                        </Badge>
                    )}
                    {account.syncStatus === 'synced' && (
                        <Badge variant="outline" className="shrink-0">
                            已同步
                        </Badge>
                    )}
                </ItemTitle>
                <ItemDescription className={isAbnormal || isSyncBroken ? 'line-clamp-2 text-xs' : 'truncate text-xs'}>
                    {description}
                </ItemDescription>
            </ItemContent>
            <ItemActions className="shrink-0 gap-1">
                <span
                    className={`size-2 shrink-0 rounded-full ${WECHAT_STATUS_DOT_CLASS[account.status]}`}
                    aria-label={WECHAT_STATUS_LABELS[account.status]}
                    title={WECHAT_STATUS_LABELS[account.status]}
                />
                {isCurrent && (
                    <Badge variant="default" className="shrink-0">
                        当前
                    </Badge>
                )}
                <WechatAccountMenu
                    account={account}
                    isDisabled={isTesting}
                    align="end"
                    shouldStopPropagation
                    onTest={() => onTest(account.id)}
                    onShowQrcode={() => onShowQrcode(account)}
                    onOpenBackend={onOpenBackend}
                    onEdit={() => onEdit(account)}
                    onEditCredentials={() => onEditCredentials(account)}
                    onSync={() => onSync(account.id)}
                    onRemove={() => onRemove(account)}
                />
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </ItemActions>
        </Item>
    )
}

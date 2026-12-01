/**
 * 账号页页脚：只保留新建图文入口。
 * 复用约定：外壳槽位取 components/AppPage 的 AppFooter，新建入口取 components/Button。
 * 关键约束：账号信息与账号操作已上移到页头的公众号信息卡，页脚不再重复承载；
 * 图文写操作进行中用 isBusy 禁用，避免并发提交。
 */
import { Plus } from 'lucide-react'
import { AppFooter } from '@webview/components/AppPage'
import { Button } from '@webview/components/Button'
import type { JSX } from 'react'

interface WechatPostFooterProps {
    /** 图文写操作进行中：禁用新建图文 */
    isBusy: boolean
    onCreateNews: () => void
}

export function WechatPostFooter({ isBusy, onCreateNews }: WechatPostFooterProps): JSX.Element {
    return (
        <AppFooter className="justify-end pt-2">
            <Button
                size="icon-xs"
                variant="primary"
                disabled={isBusy}
                tooltip="新建图文"
                aria-label="新建图文"
                onClick={onCreateNews}
            >
                <Plus />
            </Button>
        </AppFooter>
    )
}

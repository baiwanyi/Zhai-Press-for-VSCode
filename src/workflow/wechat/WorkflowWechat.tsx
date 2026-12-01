/**
 * 公众号工作流页：内容归属为公众号时由 WorkflowScreen 渲染，内部按分区切换账号管理、五项运营菜单与常驻分区。
 * 复用约定：账号作用域取 hooks/useWechatAccountScope（宿主写入的当前账号），分区页各自负责取数与渲染，
 * 对话、媒体、校对等常驻分区直接交给 layout/WorkflowResidentSection；
 * 侧边导航在 WorkflowScreen 层常驻，本页不自绘导航、也不处理宿主视图请求。
 * 关键约束：常驻分区先于账号状态分派——打开一篇图文文章就能用对话、媒体与校对，不能因未选账号被挡；
 * 对话作用域由当前账号构造 `wechat@{accountId}`，不从图文目录推导（目录不承载账号信息）；
 * 账号读取中与未选账号、读取失败都交给 Empty（加载态 / 引导空态 / 失败重试），与工作流其他页同一外观；
 * 分区页按账号 id 作 key，切换账号即重挂载，弹窗、表单与分页状态随卸载清空。
 */
import { Send } from 'lucide-react'
import { Empty } from '@webview/blocks/Empty'
import { Button } from '@webview/components/Button'
import { WechatAccountPage } from './account/WechatAccountPage'
import { WechatCommentPage } from './comment/WechatCommentPage'
import { WechatFansPage } from './fans/WechatFansPage'
import { useWechatAccountScope } from './hooks/useWechatAccountScope'
import { WechatMaterialPage } from './material/WechatMaterialPage'
import { WechatMenuPage } from './menu/WechatMenuPage'
import { WechatPendingSection } from './pending/WechatPendingSection'
import { WechatStatsPage } from './stats/WechatStatsPage'
import type { WorkflowSection } from '../layout/workflowSections'
import type { JSX } from 'react'
import { RESIDENT_SECTIONS, WECHAT_MODULE_KEY } from '../layout/contentScope'
import { WorkflowResidentSection } from '../layout/WorkflowResidentSection'

interface WorkflowWechatProps {
    /** 当前分区：由 WorkflowScreen 托管，与侧边导航同源 */
    section: WorkflowSection
    /** 当前活跃文档的相对路径：常驻分区里的单文件快照以它为键 */
    docPath: string | null
}

export function WorkflowWechat({ section, docPath }: WorkflowWechatProps): JSX.Element {
    const { account, status, error, reload } = useWechatAccountScope()
    /** 对话作用域固定为模块键：公众号 AI 对话是模块级会话，切换公众号不切会话 */
    const scopeDir = WECHAT_MODULE_KEY

    // 常驻分区与账号无关：打开图文文章时对话、媒体、校对要直接可用
    if (RESIDENT_SECTIONS.includes(section)) {
        return <WorkflowResidentSection section={section} scopeDir={scopeDir} docPath={docPath} />
    }

    // 账号管理不依赖「已选账号」：未选账号时正是从这里挑选、新增与同步
    if (section === 'account') {
        return <WechatAccountPage />
    }

    if (status === 'loading') {
        return <Empty className="h-full" title="正在读取公众号..." isLoading />
    }

    if (status === 'error' || account === null) {
        const isError = status === 'error'
        return (
            <Empty
                className="h-full"
                icon={Send}
                title={isError ? '公众号账号读取失败' : '还没有选择公众号'}
                description={
                    isError
                        ? (error ?? '请稍后重试')
                        : '运营功能都作用在某个具体公众号上：先在「账号管理」里添加账号并同步，点进任意账号即可选中。'
                }
            >
                {isError ? (
                    <Button variant="outline" onClick={() => void reload()}>
                        重试
                    </Button>
                ) : null}
            </Empty>
        )
    }

    switch (section) {
        case 'material':
            return <WechatMaterialPage key={account.id} account={account} />
        case 'menu':
            return <WechatMenuPage key={account.id} account={account} />
        case 'fans':
            return <WechatFansPage key={account.id} account={account} />
        case 'stats':
            return <WechatStatsPage key={account.id} account={account} />
        case 'comment':
            return <WechatCommentPage key={account.id} account={account} />
        default:
            return <WechatPendingSection section={section} accountName={account.name} />
    }
}

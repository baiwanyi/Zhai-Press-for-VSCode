/**
 * 公众号工作流主页面：按分区装配账号管理、运营功能与常驻写作能力。
 * 复用约定：账号作用域取 useWechatAccountScope，常驻分区交 WorkflowResidentSection，
 * 运营分区沿用既有子页面与 AppPage/Empty 统一外壳，不重复实现取数与列表渲染。
 * 关键约束：常驻分区与账号管理先于账号状态判定，没有选中账号也能使用；
 * 从账号管理返回运营分区时刷新账号快照，避免旧账号残留；
 * 对话作用域固定 WECHAT_MODULE_KEY，子页按账号 id 重挂载以清空表单与分页状态。
 */
import { Send } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { WechatAccountSummary } from '@shared/types/wechat'
import { Empty } from '@webview/blocks/Empty'
import { Button } from '@webview/components/Button'
import { WechatAccountPage } from './account/WechatAccountPage'
import { WechatCommentPage } from './comment/WechatCommentPage'
import { WechatFansPage } from './fans/WechatFansPage'
import { useWechatAccountScope, type WechatAccountScopeState } from './hooks/useWechatAccountScope'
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

interface WechatAccountGateProps {
    state: WechatAccountScopeState
    /** 账号就绪后才渲染运营分区，避免子页在空作用域上取数 */
    children: (account: WechatAccountSummary) => JSX.Element
}

/** 账号状态边界：把加载、读取失败与未选账号收敛到同一处，运营子页只接收确定账号 */
function WechatAccountGate({ state, children }: WechatAccountGateProps): JSX.Element {
    const { account, status, error, reload } = state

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

    return children(account)
}

interface WechatSectionContentProps {
    section: WorkflowSection
    account: WechatAccountSummary
}

/** 运营分区路由：按账号 id 作 key，切号即重挂载，弹窗、表单与分页状态随卸载清空 */
function WechatSectionContent({ section, account }: WechatSectionContentProps): JSX.Element {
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

export function WorkflowWechat({ section, docPath }: WorkflowWechatProps): JSX.Element {
    const scope = useWechatAccountScope()
    const { reload } = scope
    const previousSectionRef = useRef(section)

    /** 账号页里切了账号后，回到运营分区时重拉一次作用域，避免子页继续用旧账号 */
    useEffect(() => {
        const previous = previousSectionRef.current
        previousSectionRef.current = section
        if (previous === 'account' && section !== 'account' && !RESIDENT_SECTIONS.includes(section)) {
            void reload()
        }
    }, [reload, section])

    // 常驻分区与账号无关：打开图文文章时对话、媒体、校对要直接可用
    if (RESIDENT_SECTIONS.includes(section)) {
        return <WorkflowResidentSection section={section} scopeDir={WECHAT_MODULE_KEY} docPath={docPath} />
    }

    // 账号管理不依赖「已选账号」：未选账号时正是从这里挑选、新增与同步
    if (section === 'account') {
        return <WechatAccountPage />
    }

    return (
        <WechatAccountGate state={scope}>
            {(account) => <WechatSectionContent section={section} account={account} />}
        </WechatAccountGate>
    )
}

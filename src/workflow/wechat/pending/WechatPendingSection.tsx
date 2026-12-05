/**
 * 待接入分区的占位：为尚未提供实现的分区给出通用说明，而不是渲染空白页或假数据。
 * 复用约定：外壳取 components/AppPage，空态取 @webview/blocks/Empty，与其它分区页视觉一致。
 * 关键约束：公众号六个专属分区均已接入，本组件只作路由兜底；文案不指向任何具体分区，
 * 万一出现未登记分区也能明确告知用户，不抛错也不渲染空 div。
 */
import { Construction } from 'lucide-react'
import { Empty } from '@webview/blocks/Empty'
import { AppContent, AppDescription, AppHeader, AppPage, AppTitle } from '@webview/components/AppPage'
import type { WorkflowSection } from '../../layout/workflowSections'
import type { JSX } from 'react'

interface WechatPendingSectionProps {
    section: WorkflowSection
    /** 当前账号名：占位页也告诉用户「这些功能将作用在哪个账号上」 */
    accountName: string
}

export function WechatPendingSection({ section, accountName }: WechatPendingSectionProps): JSX.Element {
    return (
        <AppPage>
            <AppHeader align="start">
                <AppTitle>未开放分区</AppTitle>
                <AppDescription>{accountName}</AppDescription>
            </AppHeader>
            <AppContent className="flex min-h-0 flex-1 flex-col justify-center">
                <Empty
                    icon={Construction}
                    title="该分区暂未开放"
                    description={`当前公众号工作流尚未提供「${section}」分区的功能，请从左侧导航选择其它分区。`}
                />
            </AppContent>
        </AppPage>
    )
}

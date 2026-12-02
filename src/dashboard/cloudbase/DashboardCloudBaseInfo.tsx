/**
 * 仪表盘云开发信息卡片：按控制器状态选择展示态，正常态组合标题、资源点与模块明细，更多操作经下拉菜单承载。
 * 复用约定：状态与请求由 useCloudbaseCardController 供给，卡片骨架、四态视图、标题元信息、操作区与用量展示
 * 均取 layout/ 组件；本组件只做视图编排。
 * 关键约束：未配对时引导页面内绑定，未配置时引导启用；零值不得伪装成真实用量；
 * 手动刷新 30 秒冷却，数据回包由控制器保证卸载后不回写。
 */
'use client'

import { Alert, AlertDescription } from '@components/ui/alert'
import { CardContent } from '@components/ui/card'
import { formatClockTime } from '@shared/utils/format'
import { useRemountDialog } from '@webview/hooks/useRemountDialog'
import { CreatePairingDialog } from './CreatePairingDialog'
import { DeviceRevokeDialog } from './DeviceRevokeDialog'
import { useCloudbaseCardController } from './hooks/useCloudbaseCardController'
import { CloudbaseCardActions } from './layout/CloudbaseCardActions'
import { ErrorView, LoadingView, UnconfiguredView, UnpairedView } from './layout/CloudbaseStateViews'
import { CloudbaseTitleMeta } from './layout/CloudbaseTitleMeta'
import { InfoCard } from './layout/InfoCard'
import { ModuleCreditsPopover } from './layout/ModuleCreditsPopover'
import { UsageSummary } from './layout/UsageSummary'
import type { JSX } from 'react'

/** 云开发信息卡片 */
export function DashboardCloudBaseInfo(): JSX.Element {
    const { state, isEnabling, handleRefresh, handleEnable, handleRevoked, reloadStatus } = useCloudbaseCardController()
    const revokeDialog = useRemountDialog()
    const createPairingDialog = useRemountDialog()

    // 状态已确认配对但信息尚未回来时也要显示骨架，避免闪现「暂无可用信息」；
    // 已确认未配对（paired=false）时不显示骨架，让下面的引导卡片立即呈现。
    if (state.status === 'loading' && state.data === null && state.paired !== false) {
        return <LoadingView />
    }

    if (state.envConfigured && state.paired === false) {
        return (
            <>
                <UnpairedView error={state.error} onBind={createPairingDialog.open} />
                <CreatePairingDialog
                    key={createPairingDialog.key}
                    open={createPairingDialog.isOpen}
                    onOpenChange={createPairingDialog.setOpen}
                    onBound={() => void reloadStatus()}
                />
            </>
        )
    }

    if (!state.envConfigured && state.paired === false) {
        return (
            <UnconfiguredView error={state.error} isEnabling={isEnabling} onEnable={() => void handleEnable()} />
        )
    }

    if (state.status === 'error' || state.data === null) {
        return <ErrorView message={state.error} cooldownLeft={state.cooldownLeft} onRetry={handleRefresh} />
    }

    const { data } = state
    const { credits } = data
    const fetchedAt = formatClockTime(data.fetchedAt)
    const envDetail = (
        <>
            {data.env.alias || data.env.maskedEnvId || '未绑定环境'}
            {data.env.packageName ? ` · ${data.env.packageName}` : ''}
            {fetchedAt.length > 0 ? ` · ${fetchedAt} 更新` : ''}
        </>
    )
    const usageSummary = <UsageSummary credits={credits} />

    return (
        <InfoCard
            description={envDetail}
            titleSuffix={
                <CloudbaseTitleMeta env={data.env} billing={data.billing} isReachable={state.isReachable} />
            }
            action={
                <CloudbaseCardActions
                    onRefresh={handleRefresh}
                    onRevoke={revokeDialog.open}
                    isDisabled={state.cooldownLeft > 0 || state.status === 'loading'}
                />
            }
        >
            <CardContent className="flex flex-col gap-2 text-xs">
                {!data.isLive && (
                    <Alert>
                        <AlertDescription>管理 API 暂不可用，当前显示为降级数据</AlertDescription>
                    </Alert>
                )}

                {credits.modules.length > 0 ? (
                    <ModuleCreditsPopover modules={credits.modules}>{usageSummary}</ModuleCreditsPopover>
                ) : (
                    usageSummary
                )}
            </CardContent>
            <DeviceRevokeDialog
                key={revokeDialog.key}
                open={revokeDialog.isOpen}
                onOpenChange={revokeDialog.setOpen}
                onRevoked={handleRevoked}
            />
        </InfoCard>
    )
}

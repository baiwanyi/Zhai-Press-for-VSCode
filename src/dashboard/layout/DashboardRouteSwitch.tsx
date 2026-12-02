/**
 * 仪表盘路由分派：按页内路由渲染概览首页、作品列表与详情、公众号图文列表与指定账号图文页、回收站。
 * 复用 ../core/routing 的路由工厂构造子页面回调，子页面只接收导航回调，不自行读写 hash。
 * 关键约束：`#/wechat` 直接落到图文列表（不再先进账号列表），未选账号时由页面给空态与添加账号入口；
 * 作品详情以 dirPath、指定账号图文页以 accountId 作 key，切换对象即重挂载，
 * 分批渲染计数与滚动位置随之重置；未登记的路由名一律回概览首页。
 */
import { request } from '@shared/utils/bridge'
import { toastError } from '@webview/components/Toast'
import type { DashboardRoute } from '../core/routing'
import type { JSX } from 'react'
import { createPressProjectRoute, createPressRoute, createWechatRoute } from '../core/routing'
import { Dashboard } from '../dashboard'
import { DashboardPress } from '../press/DashboardPress'
import { DashboardPressProject } from '../press/DashboardPressProject'
import { DashboardTrash } from '../trash/DashboardTrash'
import { DashboardWechatPost } from '../wechat/DashboardWechatPost'

interface DashboardRouteSwitchProps {
    route: DashboardRoute
    onNavigate: (route: DashboardRoute) => void
}

export function DashboardRouteSwitch({ route, onNavigate }: DashboardRouteSwitchProps): JSX.Element {
    switch (route.name) {
        case 'pressProject':
            return (
                <DashboardPressProject
                    key={route.dirPath}
                    dirPath={route.dirPath}
                    onBack={() => onNavigate(createPressRoute())}
                />
            )
        case 'trash':
            return <DashboardTrash />
        case 'press':
            return <DashboardPress onOpenProject={(dirPath) => onNavigate(createPressProjectRoute(dirPath))} />
        case 'wechat':
            // 公众号管理直达图文列表：未选账号时给空态与添加账号入口，账号管理已移入工作流
            return (
                <DashboardWechatPost
                    key="wechat"
                    accountId={null}
                    onRemoved={() => onNavigate(createWechatRoute())}
                    onAddAccount={() => {
                        // 直达「账号管理」分区：只打开模块会落在默认分区，用户还得自己找入口
                        void request('workflow/open', { module: 'wechat', section: 'account' }).catch(toastError)
                    }}
                />
            )
        case 'wechatAccount':
            // 账号切换即重挂载：图文列表按账号重新取数，不沿用上一个账号的快照
            return (
                <DashboardWechatPost
                    key={route.accountId}
                    accountId={route.accountId}
                    onRemoved={() => onNavigate(createWechatRoute())}
                    onAddAccount={() => {
                        // 直达「账号管理」分区：只打开模块会落在默认分区，用户还得自己找入口
                        void request('workflow/open', { module: 'wechat', section: 'account' }).catch(toastError)
                    }}
                />
            )
        default:
            return <Dashboard onNavigate={onNavigate} />
    }
}

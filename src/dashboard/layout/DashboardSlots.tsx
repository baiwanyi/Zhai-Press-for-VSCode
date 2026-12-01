/**
 * 仪表盘概览区：纵向排列的卡片式槽位，首位展示云开发信息，次位为待办事项模块。
 * 复用约定：云开发信息卡片经宿主请求读取新增 cloudbase-info 云函数，待办模块继续使用既有数据层。
 * 关键约束：槽位一律全宽——待办模块含清单标签、条目列表与输入区，半宽下无法使用。
 */
import type { JSX } from 'react'
import { DashboardCloudBaseInfo } from '../cloudbase/DashboardCloudBaseInfo'
import { DashboardTodo } from '../todo/DashboardTodo'

export function DashboardSlots(): JSX.Element {
    return (
        <div className="flex flex-col gap-2 py-1">
            <DashboardCloudBaseInfo />
            <DashboardTodo />
        </div>
    )
}

/**
 * 账号页页头：账号名与状态、返回入口，以及搜索栏、添加图文按钮、状态筛选与排序下拉。
 * 复用约定：外壳槽位取 components/AppPage（AppHeader / AppTitle / AppDescription / AppMenu），
 * 搜索取 @components/ui/input，下拉取 @components/ui/select，选项与收窄口径取 ../constants。
 * 关键约束：搜索栏在页头、添加按钮位于其右侧操作区，搜索只做本地过滤；
 * 本组件只负责展示与回传选定值，不持有筛选状态、不解析路由；
 * 收窄在回传前完成（readNewsFilter / readNewsSort），避免把任意字符串当成筛选条件。
 */
import { Plus } from 'lucide-react'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { WechatAccountSummary } from '@shared/types/wechat'
import { AppDescription, AppHeader, AppMenu, AppTitle } from '@webview/components/AppPage'
import { Button } from '@webview/components/Button'
import type { NewsFilter, NewsSort } from '../constants'
import type { JSX } from 'react'
import { DashboardBackAction } from '../../layout/DashboardBackAction'
import { FILTER_OPTIONS, readNewsFilter, readNewsSort, SORT_OPTIONS } from '../constants'

interface WechatPostHeaderProps {
    account: WechatAccountSummary
    /** 状态摘要：正常态给三段元信息，异常态给宿主的状态提示 */
    statusText: string
    /** 搜索关键词：按图文标题与文章标题本地过滤 */
    keyword: string
    filter: NewsFilter
    sort: NewsSort
    /** 新建图文：搜索栏右侧操作区 */
    isCreateDisabled: boolean
    onKeywordChange: (value: string) => void
    onFilterChange: (value: NewsFilter) => void
    onSortChange: (value: NewsSort) => void
    onCreate: () => void
}

export function WechatPostHeader({
    account,
    statusText,
    keyword,
    filter,
    sort,
    isCreateDisabled,
    onKeywordChange,
    onFilterChange,
    onSortChange,
    onCreate,
}: WechatPostHeaderProps): JSX.Element {
    return (
        <AppHeader align="start">
            <AppTitle tooltip={account.name}>{account.name}</AppTitle>
            <DashboardBackAction kind="home" />
            <DashboardBackAction kind="back" />
            <AppDescription>{statusText}</AppDescription>
            <AppMenu>
                <Input
                    value={keyword}
                    placeholder="搜索图文或文章标题"
                    aria-label="搜索图文"
                    className="min-w-40 flex-1"
                    onChange={(event) => onKeywordChange(event.target.value)}
                />
                <Button variant="primary" disabled={isCreateDisabled} onClick={onCreate}>
                    <Plus data-icon="inline-start" />
                    添加图文
                </Button>
                <Select value={filter} onValueChange={(value) => onFilterChange(readNewsFilter(value))}>
                    <SelectTrigger size="sm" aria-label="状态筛选" className="min-w-28 flex-1">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {FILTER_OPTIONS.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                                {item.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Select value={sort} onValueChange={(value) => onSortChange(readNewsSort(value))}>
                    <SelectTrigger size="sm" aria-label="排序方式" className="min-w-28 flex-1">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {SORT_OPTIONS.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                                {item.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </AppMenu>
        </AppHeader>
    )
}

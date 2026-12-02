/**
 * 公众号图文页页头：账号名、返回入口，以及搜索栏、添加图文按钮与收纳状态筛选和排序的筛选菜单。
 * 复用约定：外壳槽位取 components/AppPage（AppHeader / AppTitle / AppAction / AppMenu），
 * 搜索取 @components/ui/input-group，筛选菜单取 @components/ui/dropdown-menu，选项与收窄口径取 ../constants。
 * 关键约束：搜索栏与筛选菜单并列在页头整行、筛选菜单居右，添加图文位于标题行动作区；
 * 本组件只负责展示与回传选定值，不持有筛选状态、不解析路由；
 * 收窄在回传前完成（readNewsFilter / readNewsSort），避免把任意字符串当成筛选条件。
 */
import { ListFilter, Plus, Search } from 'lucide-react'
import { useId } from 'react'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@components/ui/input-group'
import type { WechatAccountSummary } from '@shared/types/wechat'
import { AppAction, AppHeader, AppMenu, AppTitle } from '@webview/components/AppPage'
import { Button } from '@webview/components/Button'
import type { NewsFilter, NewsSort } from '../constants'
import type { JSX } from 'react'
import { DashboardBackAction } from '../../layout/DashboardBackAction'
import { FILTER_OPTIONS, readNewsFilter, readNewsSort, SORT_OPTIONS } from '../constants'

/** 筛选菜单入口文案：aria-label、tooltip 与菜单名称同源 */
const FILTER_MENU_LABEL = '筛选'

interface WechatPostHeaderProps {
    account: WechatAccountSummary
    /** 搜索关键词：按图文标题与文章标题本地过滤 */
    keyword: string
    filter: NewsFilter
    sort: NewsSort
    /** 新建图文：标题行动作区 */
    isCreateDisabled: boolean
    onKeywordChange: (value: string) => void
    onFilterChange: (value: NewsFilter) => void
    onSortChange: (value: NewsSort) => void
    onCreate: () => void
}

export function WechatPostHeader({
    account,
    keyword,
    filter,
    sort,
    isCreateDisabled,
    onKeywordChange,
    onFilterChange,
    onSortChange,
    onCreate,
}: WechatPostHeaderProps): JSX.Element {
    const filterLabelId = useId()
    const sortLabelId = useId()

    return (
        <AppHeader align="start">
            <AppTitle tooltip={account.name}>{account.name}</AppTitle>
            <DashboardBackAction kind="home" />
            <AppAction>
                <Button size="icon" tooltip="添加图文" disabled={isCreateDisabled} onClick={onCreate}>
                    <Plus data-icon="inline-start" />
                </Button>
            </AppAction>
            <AppMenu>
                <InputGroup className="min-w-40 flex-1">
                    <InputGroupAddon>
                        <Search />
                    </InputGroupAddon>
                    <InputGroupInput
                        value={keyword}
                        placeholder="搜索图文或文章标题"
                        aria-label="搜索图文"
                        onChange={(event) => onKeywordChange(event.target.value)}
                    />
                </InputGroup>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="outline"
                            size="icon"
                            aria-label={FILTER_MENU_LABEL}
                            tooltip={FILTER_MENU_LABEL}
                            className="focus-visible:border-transparent focus-visible:ring-0 aria-expanded:bg-transparent"
                        >
                            <ListFilter />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" aria-label={FILTER_MENU_LABEL} className="w-44">
                        <DropdownMenuLabel id={filterLabelId}>状态筛选</DropdownMenuLabel>
                        <DropdownMenuRadioGroup
                            aria-labelledby={filterLabelId}
                            value={filter}
                            onValueChange={(value) => onFilterChange(readNewsFilter(value))}
                        >
                            {FILTER_OPTIONS.map((item) => (
                                <DropdownMenuRadioItem key={item.value} value={item.value}>
                                    {item.label}
                                </DropdownMenuRadioItem>
                            ))}
                        </DropdownMenuRadioGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel id={sortLabelId}>排序方式</DropdownMenuLabel>
                        <DropdownMenuRadioGroup
                            aria-labelledby={sortLabelId}
                            value={sort}
                            onValueChange={(value) => onSortChange(readNewsSort(value))}
                        >
                            {SORT_OPTIONS.map((item) => (
                                <DropdownMenuRadioItem key={item.value} value={item.value}>
                                    {item.label}
                                </DropdownMenuRadioItem>
                            ))}
                        </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                </DropdownMenu>
            </AppMenu>
        </AppHeader>
    )
}

/**
 * 回收站条目：一行呈现类型徽标、标题、原位置、删除人与删除时间，并支持多选、恢复与彻底删除。
 * 复用 @components/ui 的 item 条目语义与 checkbox 多选、@shared/utils/format 的相对时间、
 * blocks/DeleteConfirmButton 的图标按钮 + 二次确认。
 * 关键约束：彻底删除不可恢复，二次确认由删除入口自带，页面只负责执行删除；
 * 操作按钮固定在行尾并常显，不做悬停显隐——回收站是低频页面，常显更易发现；
 * 空标题与空操作人都必须有占位，否则按钮的可访问名与副标题会残缺。
 */
import { RotateCcw } from 'lucide-react'
import { Badge } from '@components/ui/badge'
import { Checkbox } from '@components/ui/checkbox'
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@components/ui/item'
import type { TrashItem } from '@shared/types/trash'
import { TRASH_KIND_LABELS } from '@shared/types/trash'
import { DeleteConfirmButton } from '@webview/blocks/DeleteConfirmButton'
import { Button } from '@webview/components/Button'
import { TRASH_KIND_ICONS } from './constants'
import { buildTrashItemSubtitle, readTrashItemTitle } from './utils'
import type { JSX } from 'react'

interface TrashItemRowProps {
    item: TrashItem
    isSelected: boolean
    isBusy: boolean
    onToggleSelect: () => void
    onRestore: () => void
    onPurge: () => void
}

export function TrashItemRow({
    item,
    isSelected,
    isBusy,
    onToggleSelect,
    onRestore,
    onPurge,
}: TrashItemRowProps): JSX.Element {
    const title = readTrashItemTitle(item)
    const Icon = TRASH_KIND_ICONS[item.kind]
    const subtitle = buildTrashItemSubtitle(item)

    return (
        <Item size="sm" className="rounded-full py-1.5 hover:bg-muted/60">
            <Checkbox
                checked={isSelected}
                aria-label={`选择 ${title}`}
                disabled={isBusy}
                onCheckedChange={onToggleSelect}
            />
            <ItemMedia variant="icon">
                <Icon className="size-4" />
            </ItemMedia>
            <ItemContent className="min-w-0">
                <ItemTitle className="flex min-w-0 items-center gap-1">
                    <span className="truncate">{title}</span>
                    <Badge variant="outline" className="shrink-0">
                        {TRASH_KIND_LABELS[item.kind]}
                    </Badge>
                </ItemTitle>
                <ItemDescription className="truncate text-xs">{subtitle}</ItemDescription>
            </ItemContent>
            <ItemActions className="shrink-0">
                <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`恢复 ${title}`}
                    tooltip="恢复"
                    disabled={isBusy}
                    onClick={onRestore}
                >
                    <RotateCcw />
                </Button>
                <DeleteConfirmButton
                    tooltip={`彻底删除 ${title}`}
                    title={`彻底删除「${title}」？`}
                    description={`彻底删除后无法恢复，${TRASH_KIND_LABELS[item.kind]}将从磁盘移除。`}
                    confirmLabel="彻底删除"
                    size="icon-xs"
                    className="opacity-100"
                    props={{ disabled: isBusy }}
                    onConfirm={onPurge}
                />
            </ItemActions>
        </Item>
    )
}

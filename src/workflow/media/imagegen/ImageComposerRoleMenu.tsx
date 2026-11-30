/**
 * 生图角色选择器：在输入卡片工具栏挂「角色设定」入口，列出本作品人物供切换。
 * 复用约定：菜单壳取 @components/ui 的 dropdown-menu，角色快照类型取 ../utils/prompt/sections；
 * 本组件不持有角色状态，选中值由外部芯片派生、点选结果原样上抛。
 * 关键约束：「不使用角色」固定置顶，其余按姓名拼音序排列——与人物列表的顺序口径一致；
 * 选择一个角色即替换当前角色（角色芯片按 kind 唯一），选「不使用角色」则摘掉芯片回落普通图。
 */
import { UserRound } from 'lucide-react'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@components/ui/dropdown-menu'
import { Button } from '@webview/components/Button'
import type { PromptCharacterSnapshot } from '../utils/prompt/sections'
import type { JSX } from 'react'

/** 未选角色的哨兵值：与真实角色 id 不冲突 */
const NO_CHARACTER = '__none__'

export interface ImageComposerRoleMenuProps {
    characters: readonly PromptCharacterSnapshot[]
    /** 当前角色 id：由角色芯片派生，null 表示不使用角色 */
    selectedId: string | null
    onSelect: (character: PromptCharacterSnapshot | null) => void
    disabled?: boolean
}

export function ImageComposerRoleMenu({
    characters,
    selectedId,
    onSelect,
    disabled = false,
}: ImageComposerRoleMenuProps): JSX.Element {
    /** 按姓名拼音排序；「不使用角色」由固定项承载，不参与排序 */
    const sorted = [...characters].sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'))
    const handleValueChange = (value: string): void => {
        if (value === NO_CHARACTER) {
            onSelect(null)
            return
        }
        const character = characters.find((item) => item.id === value)
        if (character !== undefined) {
            onSelect(character)
        }
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="角色设定"
                    title="角色设定"
                    disabled={disabled}
                >
                    <UserRound className="size-4" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuLabel>角色设定</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup
                    value={selectedId ?? NO_CHARACTER}
                    onValueChange={handleValueChange}
                >
                    <DropdownMenuRadioItem value={NO_CHARACTER}>不使用角色</DropdownMenuRadioItem>
                    {sorted.map((character) => (
                        <DropdownMenuRadioItem key={character.id} value={character.id}>
                            {character.name}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

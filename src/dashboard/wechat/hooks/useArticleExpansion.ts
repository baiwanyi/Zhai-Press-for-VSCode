/**
 * 图文内剩余文章的展开态：把状态、篇数同步与容器 id 收在一处。
 * 复用约定：由剩余文章列表调用，状态仅表达「是否展开」，容器 id 交给按钮做 aria 关联；
 * 不直接渲染任何 JSX，展开区域的外观与交互仍由调用方决定。
 * 关键约束：展开态与当时篇数同存，篇数在渲染期变化时立即重置，避免删后加回沿用旧展开态；
 * toggle 按当前篇数写入状态，确保外层层数变化后不会误恢复到上一次展开态。
 */
import { useCallback, useId, useState } from 'react'

export interface ArticleExpansionState {
    isExpanded: boolean
    toggle: () => void
    containerId: string
}

export function useArticleExpansion(articleCount: number): ArticleExpansionState {
    /** 展开态与当时的篇数同存：篇数在渲染期变化时立即重置，避免删后加回又沿用旧展开态 */
    const [expandState, setExpandState] = useState({ articleCount, isExpanded: false })
    if (expandState.articleCount !== articleCount) {
        setExpandState({ articleCount, isExpanded: false })
    }
    const containerId = useId()

    const toggle = useCallback((): void => {
        setExpandState((previous) => ({ articleCount, isExpanded: !previous.isExpanded }))
    }, [articleCount])

    return { isExpanded: expandState.isExpanded, toggle, containerId }
}

/**
 * 回收站数据：拉取 trash/list 并暴露加载状态、保留天数与重载入口。
 * 复用 @shared/utils/bridge 的请求封装与 @shared/utils/error 的错误归一。
 * 关键约束：恢复与清除由页面动作完成后调用 reload 主动刷新，不订阅宿主广播（回收站不在索引库内）；
 * 并发重拉只接受最后一次回包；加载失败保留上一次成功结果与保留天数供重试，
 * 但页面在失败态只展示错误提示，不渲染旧列表。
 */
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { TrashItem, TrashListResult } from '@shared/types/trash'
import { request } from '@shared/utils/bridge'
import { toErrorText } from '@shared/utils/errorText'
import type { TrashStatus } from './types'

/** 保留天数缺省值：与宿主配置默认值同源，首屏未返回前先按 30 天展示 */
const DEFAULT_RETENTION_DAYS = 30

export interface TrashState {
    items: TrashItem[]
    /** 自动清理天数：0 表示不自动清理 */
    retentionDays: number
    status: TrashStatus
    error: string | null
    reload: () => Promise<void>
}

export function useTrash(): TrashState {
    const [items, setItems] = useState<TrashItem[]>([])
    const [retentionDays, setRetentionDays] = useState(DEFAULT_RETENTION_DAYS)
    const [status, setStatus] = useState<TrashStatus>('loading')
    const [error, setError] = useState<string | null>(null)
    /** 重拉序号：只接受最后一次发起的回包，避免并发刷新的旧结果覆盖新快照 */
    const reloadSeqRef = useRef(0)

    const reload = useCallback(async (): Promise<void> => {
        const seq = reloadSeqRef.current + 1
        reloadSeqRef.current = seq
        try {
            const result = await request<TrashListResult>('trash/list')
            if (seq !== reloadSeqRef.current) {
                return
            }
            setItems(result.items)
            setRetentionDays(result.retentionDays)
            setStatus('ready')
            setError(null)
        } catch (cause) {
            if (seq !== reloadSeqRef.current) {
                return
            }
            setStatus('error')
            setError(toErrorText(cause))
        }
    }, [])

    useEffect(() => {
        void reload()
    }, [reload])

    return { items, retentionDays, status, error, reload }
}

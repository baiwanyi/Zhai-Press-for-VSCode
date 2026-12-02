/**
 * 回收站视图态类型：类型筛选值与加载状态，供数据 Hook、展示组件与纯函数共用。
 * 复用 @shared/types/trash 的内容类型；本文件只放前端视图态，不承载宿主契约。
 * 关键约束：展示组件只依赖本文件，不反向依赖数据 Hook；新增筛选值须同步 constants 的 TRASH_FILTERS。
 */
import type { TrashContentKind } from '@shared/types/trash'

/** 筛选值：'all' 表示不按类型过滤 */
export type TrashFilter = 'all' | TrashContentKind

/** 回收站加载状态：ready 表示已拿到快照，error 表示最近一次拉取失败 */
export type TrashStatus = 'loading' | 'ready' | 'error'

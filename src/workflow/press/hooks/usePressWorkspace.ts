/**
 * 写作工作区装配：按作品目录读取宿主文档、解析成草稿，并负责草稿的落盘。
 * 复用约定：文档解析交给 ../pressDocument 的 parseProjectWorkspace，序列化交给 ../pressSerialize，
 * 请求统一走 @shared/utils/bridge（方法名受 HostMethodName 约束），错误经 @shared/utils/error 的 toastError 提示。
 * 设定按标签页拆分落点：基本信息写 README，世界观与金手指各写自己的文档，
 * 势力 / 地点 / 物品各写一份条目文档；大纲按功能模块分段，编辑哪一段就只提交哪一段
 * （scheduleFlush 携带段落键），结构性操作与回填才整体落盘；字段输入统一走防抖写盘。
 * 关键约束：草稿同时存在于 ref 与 state 两份——写盘与合并读 ref（最新值），渲染读 state；
 * 写盘串行排队，防抖窗口内同范围的多次输入合并成一次请求；切换作品要清掉未到期的防抖任务，
 * 否则上一个作品的草稿会被写进新作品；整体卸载则改为立即写盘，切模块时输入不随页面消失。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { parseProjectWorkspace } from '@shared/markdown/format/pressDocument'
import {
    serializeBasicSection,
    serializeCharacterBlocks,
    serializeGoldenFingerSection,
    serializeLoreBlocks,
    serializeOutlineSection,
    serializeReadmeMeta,
    serializeWorldSection,
} from '@shared/markdown/format/pressSerialize'
import type {
    PressApplyRequest,
    PressApplyResult,
    PressProjectSummary,
    PressWorkspaceRequest,
    PressWorkspaceResult,
} from '@shared/types/press'
import { PRESS_OUTLINE_SECTION_KEYS, isPressWorkspaceChangedState } from '@shared/types/press'
import { onState, request } from '@shared/utils/bridge'
import { toastError, toastSuccess } from '@webview/components/Toast'
import type { LoreKind, OutlineSectionKey, OutlineWorkspace } from '../types'

/** 即时保存的防抖时长：字段输入停止后写盘，结构性操作不走防抖 */
const SAVE_DEBOUNCE_MS = 600

/** 可独立写盘的文档范围：设定按标签页各写一份，资料条目按分类各写一份，角色与大纲各自成一份 */
export type PersistScope = 'basic' | 'world' | 'power' | LoreKind | 'characters' | 'outline'

/** 加载状态：作品文档读取中、未打开作品（展示初始页）、已就绪（渲染工作区） */
export type WorkspaceStatus = 'loading' | 'empty' | 'ready'

/** 立即写盘的可选行为：删除人物或条目时随请求带出待删块，成功后可附一句提示 */
export interface FlushOptions {
    deleted?: { name: string; id: string }
    /** 删除资料条目：kind 决定写哪份文档的删除名单，id 用于清理设定图 */
    deletedLore?: { kind: LoreKind; name: string; id: string }
    successMessage?: string
    /**
     * 本次要写的大纲段落：只提交这些段落，其余段落保持原样。
     * 未指定时写全部段落——新增卷章这类结构性操作会同时影响卷章与节奏，必须整体落盘。
     */
    outlineSections?: readonly OutlineSectionKey[]
}

export interface PressWorkspaceState {
    status: WorkspaceStatus
    /** 已载入作品的目录：角色卡读写按它定位，未载入为 null */
    projectDir: string | null
    workspace: OutlineWorkspace | null
    /** 索引库聚合出的作品清单：初始页据此给出可选入口 */
    projects: PressProjectSummary[]
    /** 读取最新草稿：写盘与合并时用，避免闭包拿到旧值 */
    getWorkspace: () => OutlineWorkspace | null
    updateWorkspace: (recipe: (previous: OutlineWorkspace) => OutlineWorkspace) => void
    flush: (scopes: Set<PersistScope>, options?: FlushOptions) => Promise<void>
    scheduleFlush: (scope: PersistScope) => void
    /** 重新读取当前作品：读取失败或空态重试时调用，会先回到 loading */
    reload: () => void
}

interface WorkspaceLoadState {
    status: WorkspaceStatus
    projectDir: string | null
    workspace: OutlineWorkspace | null
    projects: PressProjectSummary[]
}

/** 初始状态按读取中处理，避免先闪一帧空态再跳内容 */
const INITIAL_LOAD_STATE: WorkspaceLoadState = {
    status: 'loading',
    projectDir: null,
    workspace: null,
    projects: [],
}

export function usePressWorkspace(projectDir: string | null): PressWorkspaceState {
    const [loadState, setLoadState] = useState<WorkspaceLoadState>(INITIAL_LOAD_STATE)
    /** 重读计数：读取失败或空态重试时递增，effect 据此重新走一次 press/workspace */
    const [reloadToken, setReloadToken] = useState(0)
    /** 草稿与作品目录快照：写盘时取最新值，避免闭包里拿到旧 state */
    const workspaceRef = useRef<OutlineWorkspace | null>(null)
    const dirRef = useRef('')
    /** 防抖窗口内累积的待写范围：同一窗口的多次输入合并成一次请求 */
    const pendingScopesRef = useRef<Set<PersistScope>>(new Set())
    /** 防抖窗口内累积的大纲段落：只写变动段落，未收集到任何段落时按整体落盘 */
    const pendingOutlineSectionsRef = useRef<Set<OutlineSectionKey>>(new Set())
    const debounceRef = useRef<number | null>(null)
    /** 写盘串行队列：防抖写入与立即写入排队执行，避免并发覆盖同一份文档 */
    const queueRef = useRef<Promise<void>>(Promise.resolve())

    useEffect(() => {
        // 切作品先清掉未到期的防抖任务：它属于上一个作品的草稿，不能写进新作品
        if (debounceRef.current !== null) {
            window.clearTimeout(debounceRef.current)
            debounceRef.current = null
        }
        pendingScopesRef.current = new Set()
        pendingOutlineSectionsRef.current = new Set()
        let isCancelled = false
        const load = async (): Promise<void> => {
            setLoadState(INITIAL_LOAD_STATE)
            try {
                const payload: PressWorkspaceRequest = projectDir === null ? {} : { dirPath: projectDir }
                const result = await request<PressWorkspaceResult>('press/workspace', payload)
                if (isCancelled) {
                    return
                }
                if (result.project === null) {
                    setLoadState({ status: 'empty', projectDir: null, workspace: null, projects: result.projects })
                    return
                }
                const parsed = parseProjectWorkspace(
                    result.project.files,
                    result.project.settingSections,
                    result.project.name,
                )
                workspaceRef.current = parsed
                dirRef.current = result.project.dirPath
                setLoadState({
                    status: 'ready',
                    projectDir: result.project.dirPath,
                    workspace: parsed,
                    projects: result.projects,
                })
            } catch (cause) {
                if (isCancelled) {
                    return
                }
                toastError(cause)
                workspaceRef.current = null
                dirRef.current = ''
                setLoadState({ status: 'empty', projectDir: null, workspace: null, projects: [] })
            }
        }
        void load()
        return (): void => {
            isCancelled = true
        }
    }, [projectDir, reloadToken])

    /** 重读当前作品：计数递增即可让上面的 effect 重跑，读取失败或空态重试时用 */
    const reload = useCallback((): void => {
        setReloadToken((token) => token + 1)
    }, [])

    /**
     * 立即写盘：把指定范围的最新草稿序列化成段落交给宿主合并，未带上的文档保持原样。
     * 关键约束：写入排在队列尾部串行执行，避免多次保存并发覆盖同一份文档；
     * 返回值在写盘结束（成功或失败）后 resolve，页面据此结束保存态；
     * 删除角色时随请求带上要移除的角色块与设定图，宿主据此删块并清理图片。
     */
    const flush = useCallback((scopes: Set<PersistScope>, options: FlushOptions = {}): Promise<void> => {
        const current = workspaceRef.current
        const dirPath = dirRef.current
        if (current === null || dirPath.length === 0) {
            return Promise.resolve()
        }
        const deleted = options.deleted ?? null
        const payload: PressApplyRequest = { dirPath }
        if (scopes.has('basic')) {
            // README 的标题、读者、题材、字数目标与基本信息段落同源，一起写才不会出现两份口径
            payload.readme = serializeReadmeMeta(current.setting)
            payload.basic = serializeBasicSection(current.setting)
        }
        if (scopes.has('world')) {
            payload.world = serializeWorldSection(current.setting)
        }
        if (scopes.has('power')) {
            payload.power = serializeGoldenFingerSection(current.setting)
        }
        // 条目按分类各写一份：只带当前分类的块，保存势力时不会把地点与物品也重写一遍
        if (scopes.has('faction') || scopes.has('place') || scopes.has('item')) {
            const loreBlocks = serializeLoreBlocks(current.lore, current.characters)
            if (scopes.has('faction')) {
                payload.factions = loreBlocks.faction
            }
            if (scopes.has('place')) {
                payload.places = loreBlocks.place
            }
            if (scopes.has('item')) {
                payload.items = loreBlocks.item
            }
        }
        if (scopes.has('characters')) {
            payload.characters = serializeCharacterBlocks(current.characters)
        }
        if (scopes.has('outline')) {
            // 只提交本次涉及的大纲段落：独立编辑一类模块时，其余段落的文本不被重写；
            // 结构性操作（新增卷章 / 提取 / 生成卷纲）不指定段落，整体落盘保证卷纲与章节一致
            const keys = options.outlineSections ?? PRESS_OUTLINE_SECTION_KEYS
            const picked: Partial<Record<OutlineSectionKey, string>> = {}
            for (const key of keys) {
                picked[key] = serializeOutlineSection(key, current.plan, current.volumes, current.characters)
            }
            payload.outlineSections = picked
        }
        if (deleted !== null) {
            payload.deletedCharacterNames = [deleted.name]
            payload.deletedCharacterIds = [deleted.id]
        }
        const deletedLore = options.deletedLore ?? null
        if (deletedLore !== null) {
            payload.deletedLoreIds = [deletedLore.id]
            if (deletedLore.kind === 'faction') {
                payload.deletedFactionNames = [deletedLore.name]
            } else if (deletedLore.kind === 'place') {
                payload.deletedPlaceNames = [deletedLore.name]
            } else {
                payload.deletedItemNames = [deletedLore.name]
            }
        }
        queueRef.current = queueRef.current.then(async (): Promise<void> => {
            try {
                const result = await request<PressApplyResult>('press/apply', payload)
                if (options.successMessage !== undefined) {
                    if (result.written.length === 0) {
                        toastError('保存失败：目标文档未写入')
                        return
                    }
                    toastSuccess(options.successMessage)
                }
            } catch (cause) {
                toastError(cause)
            }
        })
        return queueRef.current
    }, [])

    /**
     * 卸载兜底：把未到期的防抖任务立即写盘。
     * 页面整体消失（切模块）时输入不能随之丢失；切作品由上方 effect 主动清空，不会走到这里。
     * 写盘只读 ref 快照，请求不依赖组件存活，卸载后仍能落到当前作品。
     */
    useEffect(
        () => (): void => {
            if (debounceRef.current !== null) {
                window.clearTimeout(debounceRef.current)
                debounceRef.current = null
            }
            const scopes = pendingScopesRef.current
            pendingScopesRef.current = new Set()
            const sections = pendingOutlineSectionsRef.current
            pendingOutlineSectionsRef.current = new Set()
            if (scopes.size > 0) {
                void flush(scopes, { outlineSections: sections.size > 0 ? [...sections] : undefined })
            }
        },
        [flush],
    )

    /**
     * 跟随仪表盘的结构变更：新增卷章、删除、移动与重命名都在仪表盘完成，
     * 这里只在「当前打开的作品」命中时重读，别处的变更与本面板无关。
     * 关键约束：重读会整份覆盖草稿，故先把未到期的防抖写盘冲出去，用户刚输入的内容不会因此丢失；
     * 但大纲范围要排除——宿主在新增卷章时已把该章补写进 大纲.md，旧草稿写盘会把它整段覆盖掉；
     * 面板未挂载时宿主不下发这条广播，下次进入作品会整份重读，不会漏状态。
     */
    useEffect(() => {
        return onState((message) => {
            if (message.channel !== 'press-workspace' || !isPressWorkspaceChangedState(message.payload)) {
                return
            }
            if (projectDir === null || message.payload.dirPath !== projectDir) {
                return
            }
            if (debounceRef.current !== null) {
                window.clearTimeout(debounceRef.current)
                debounceRef.current = null
            }
            const scopes = pendingScopesRef.current
            pendingScopesRef.current = new Set()
            pendingOutlineSectionsRef.current = new Set()
            scopes.delete('outline')
            const pending = scopes.size > 0 ? flush(scopes) : Promise.resolve()
            void pending.finally(() => {
                setReloadToken((token) => token + 1)
            })
        })
    }, [flush, projectDir])

    /**
     * 防抖写盘：字段级输入只在停顿后写一次，连续输入不会产生大量请求。
     * 大纲传入段落键时只写这些段落；不传即整体落盘（新增卷章等结构性变更）。
     */
    const scheduleFlush = useCallback(
        (scope: PersistScope, outlineSections?: readonly OutlineSectionKey[]): void => {
            pendingScopesRef.current.add(scope)
            if (outlineSections !== undefined) {
                for (const key of outlineSections) {
                    pendingOutlineSectionsRef.current.add(key)
                }
            }
            if (debounceRef.current !== null) {
                window.clearTimeout(debounceRef.current)
            }
            debounceRef.current = window.setTimeout(() => {
                debounceRef.current = null
                const scopes = pendingScopesRef.current
                pendingScopesRef.current = new Set()
                const sections = pendingOutlineSectionsRef.current
                pendingOutlineSectionsRef.current = new Set()
                void flush(scopes, { outlineSections: sections.size > 0 ? [...sections] : undefined })
            }, SAVE_DEBOUNCE_MS)
        },
        [flush],
    )

    /**
     * 草稿更新：只在已载入作品时生效，未载入时忽略，避免出现无归属的编辑。
     * 关键约束：先更新 ref 再 setState——紧随其后的写盘逻辑读 ref，才能拿到本次变更后的草稿。
     */
    const updateWorkspace = useCallback((recipe: (previous: OutlineWorkspace) => OutlineWorkspace): void => {
        const previous = workspaceRef.current
        if (previous === null) {
            return
        }
        const next = recipe(previous)
        workspaceRef.current = next
        setLoadState((state) => (state.workspace === null ? state : { ...state, workspace: next }))
    }, [])

    const getWorkspace = useCallback((): OutlineWorkspace | null => workspaceRef.current, [])

    return {
        status: loadState.status,
        projectDir: loadState.projectDir,
        workspace: loadState.workspace,
        projects: loadState.projects,
        getWorkspace,
        updateWorkspace,
        flush,
        scheduleFlush,
        reload,
    }
}

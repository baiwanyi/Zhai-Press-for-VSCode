/**
 * 图片素材数据：当前账号已上传的永久图片素材列表，以及「按选中路径上传」动作。
 * 复用约定：列表读 wechat/material/list，上传读 wechat/material/upload（前端传图库选中的路径，宿主校验归属），
 * 缩略图读 wechat/material/preview（宿主按 id 查库后内联为 data URI）；
 * 展示与错误提示交给页面，本层只做取数、状态与上传后的重拉。
 * 关键约束：上传是用户显式动作，进行中置 isUploading 阻止连点，且同一时刻只允许一张在途；
 * 同一张图按内容 hash 在宿主侧复用，前端重试不会在平台侧产生重复素材；
 * 缩略图只按新增 id 批量请求并缓存，列表重拉不会重复占用宿主带宽。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { WECHAT_MATERIAL_PREVIEW_LIMIT } from '@shared/types/wechat'
import type {
    WechatMaterialListRequest,
    WechatMaterialOpenRequest,
    WechatMaterialPreviewRequest,
    WechatMaterialPreviewResult,
    WechatMaterialRemoveRequest,
    WechatMaterialSummary,
    WechatMaterialUploadRequest,
    WechatMaterialUploadResult,
} from '@shared/types/wechat'
import { WECHAT_METHODS } from '@shared/types/wechatMethods'
import { request } from '@shared/utils/bridge'
import { toastError } from '@shared/utils/error'
import { toErrorText } from '@shared/utils/errorText'

/** 把待请求 id 按宿主上限切成多批，避免超过 20 条被整体拒绝 */
function toChunks(ids: readonly string[]): string[][] {
    const chunks: string[][] = []
    for (let index = 0; index < ids.length; index += WECHAT_MATERIAL_PREVIEW_LIMIT) {
        chunks.push(ids.slice(index, index + WECHAT_MATERIAL_PREVIEW_LIMIT))
    }
    return chunks
}

export interface WechatMaterialsState {
    materials: WechatMaterialSummary[]
    /** 素材 id → Webview 可加载的内联图片，缺失时由展示层回落占位图 */
    imageUrls: Record<string, string>
    status: 'loading' | 'ready' | 'error'
    error: string | null
    isUploading: boolean
    /** 正在删除的素材 id：据此只禁用那一行，不冻结整个列表 */
    removingId: string | null
    reload: () => Promise<void>
    /** 上传图库选中的一张图片：返回是否成功，面板据此决定是否收起 */
    uploadImage: (path: string) => Promise<boolean>
    removeMaterial: (id: string) => Promise<boolean>
    /** 在内置浏览器打开素材图片：只传 id，地址由宿主取库校验 */
    openImage: (id: string) => Promise<boolean>
}

export function useWechatMaterials(accountId: string): WechatMaterialsState {
    const [materials, setMaterials] = useState<WechatMaterialSummary[]>([])
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
    const [error, setError] = useState<string | null>(null)
    const [isUploading, setIsUploading] = useState(false)
    const [removingId, setRemovingId] = useState<string | null>(null)
    const [imageUrls, setImageUrls] = useState<Record<string, string>>({})
    const imageCacheRef = useRef<Record<string, string>>({})

    const reload = useCallback(async (): Promise<void> => {
        const payload: WechatMaterialListRequest = { accountId }
        try {
            const next = await request<WechatMaterialSummary[]>(WECHAT_METHODS.materialList, payload)
            setMaterials(Array.isArray(next) ? next : [])
            setStatus('ready')
            setError(null)
        } catch (cause) {
            setStatus('error')
            setError(toErrorText(cause))
        }
    }, [accountId])

    useEffect(() => {
        void reload()
    }, [reload])

    /**
     * 缩略图内联：素材 url 是微信图床远程地址，Webview 的 CSP 不放行，须由宿主按 id 查库后内联。
     * 关键约束：只请求新增 id 并按 id 缓存；卸载或素材列表变化后丢弃迟到结果，避免覆盖新一轮数据。
     */
    const imageIds = useMemo(() => materials.map((material) => material.id), [materials])
    useEffect(() => {
        const visibleImages = (): Record<string, string> => {
            const visible: Record<string, string> = {}
            for (const id of imageIds) {
                const dataUrl = imageCacheRef.current[id]
                if (dataUrl !== undefined) {
                    visible[id] = dataUrl
                }
            }
            return visible
        }
        const missing = imageIds.filter((id) => imageCacheRef.current[id] === undefined)
        if (missing.length === 0) {
            setImageUrls(visibleImages())
            return
        }
        let isActive = true
        void Promise.all(
            toChunks(missing).map((chunk) => {
                const payload: WechatMaterialPreviewRequest = { accountId, ids: chunk }
                return request<WechatMaterialPreviewResult>(WECHAT_METHODS.materialPreview, payload, 120_000)
                    .then((result) => result.images)
                    .catch((): Record<string, string> => ({}))
            }),
        ).then((results) => {
            // 迟到结果只有在仍属于当前素材列表时才合入，避免覆盖新一轮数据
            if (!isActive) {
                return
            }
            for (const result of results) {
                Object.assign(imageCacheRef.current, result)
            }
            setImageUrls(visibleImages())
        })
        return (): void => {
            isActive = false
        }
    }, [accountId, imageIds])

    /**
     * 上传素材：只把路径交给宿主，格式、体积与目录归属由宿主统一校验。
     * 关键约束：图片可能有数 MB，超时放宽到 120s；失败保留面板，让用户直接换一张重试。
     */
    const uploadImage = useCallback(
        async (path: string): Promise<boolean> => {
            setIsUploading(true)
            const payload: WechatMaterialUploadRequest = { accountId, path }
            try {
                const result = await request<WechatMaterialUploadResult>(
                    WECHAT_METHODS.materialUpload,
                    payload,
                    120_000,
                )
                await reload()
                toast.success(`已上传素材：${result.material.name}`)
                return true
            } catch (cause) {
                toastError(cause)
                return false
            } finally {
                setIsUploading(false)
            }
        },
        [accountId, reload],
    )

    /**
     * 删除素材：平台侧与本地映射一起清。
     * 关键约束：不可撤销——已发布文章里引用这张图的正文会失效，页面负责二次确认。
     */
    const removeMaterial = useCallback(
        async (id: string): Promise<boolean> => {
            setRemovingId(id)
            const payload: WechatMaterialRemoveRequest = { accountId, id }
            try {
                await request(WECHAT_METHODS.materialRemove, payload, 60_000)
                await reload()
                toast.success('素材已删除')
                return true
            } catch (cause) {
                toastError(cause)
                return false
            } finally {
                setRemovingId(null)
            }
        },
        [accountId, reload],
    )

    /**
     * 内置浏览器打开素材图：只把本地 id 交给宿主，地址由宿主查库并校验域名后打开。
     * 关键约束：失败用 toast 提示，不改变列表状态——打开链接失败与素材数据无关。
     */
    const openImage = useCallback(
        async (id: string): Promise<boolean> => {
            const payload: WechatMaterialOpenRequest = { accountId, id }
            try {
                await request(WECHAT_METHODS.materialOpen, payload)
                return true
            } catch (cause) {
                toastError(cause)
                return false
            }
        },
        [accountId],
    )

    return {
        materials,
        imageUrls,
        status,
        error,
        isUploading,
        removingId,
        reload,
        uploadImage,
        removeMaterial,
        openImage,
    }
}

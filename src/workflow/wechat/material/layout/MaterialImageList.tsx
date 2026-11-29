/**
 * 素材页图片分段：已上传的永久图片素材列表，支持复制地址、内置浏览器打开与删除。
 * 复用约定：列表容器与条目取 @components/ui/item，图片经 ItemHeader 置于内容上方、由 components/Image 展示，空态取 blocks/Empty，
 * 删除入口取 blocks/DeleteConfirmButton（图标按钮 + 二次确认），体积口径取 ../utils，
 * 缩略图地址取 useWechatMaterials 按 id 内联后的 data URI。
 * 关键约束：这里只列本地映射表里的素材（即真正上传过的图片），不逐条回查平台详情——
 * 平台接口有频率限制，回查会让列表在弱网下长时间转圈；
 * 素材原始 url 是微信图床远程地址，Webview 的 CSP 不放行，直接用会显示占位图；
 * 正文里的本地图片在生成图文时已自动上传，因此会出现「没主动上传却有记录」的情况，空态文案要说明；
 * 搜索在页面完成，本组件只负责三种空态的分派（加载失败、无素材、筛选无匹配）。
 */
import { Copy, ExternalLink, Images } from 'lucide-react'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemHeader, ItemTitle } from '@components/ui/item'
import { Skeleton } from '@components/ui/skeleton'
import type { WechatMaterialSummary } from '@shared/types/wechat'
import { DeleteConfirmButton } from '@webview/blocks/DeleteConfirmButton'
import { Empty } from '@webview/blocks/Empty'
import { Button } from '@webview/components/Button'
import { Image } from '@webview/components/Image'
import type { WechatListStatus } from '@webview/dashboard/wechat/utils'
import type { JSX } from 'react'
import { formatMaterialSize } from '../utils'

/** 骨架占位 key：固定三条，够覆盖首屏 */
const SKELETON_KEYS = ['i0', 'i1', 'i2'] as const

interface MaterialImageListProps {
    /** 已按关键词过滤的素材 */
    materials: WechatMaterialSummary[]
    /** 素材 id → Webview 可加载的内联图片，缺失时由 Image 回落占位图 */
    imageUrls: Record<string, string>
    /** 过滤前的总数：用于区分「没有素材」与「筛选没命中」 */
    totalCount: number
    status: WechatListStatus
    error: string | null
    /** 当前筛选关键词：无匹配时回显给用户 */
    keyword: string
    /** 正在删除的素材 id：只禁用那一行 */
    removingId: string | null
    onCopy: (material: WechatMaterialSummary) => void
    onOpen: (material: WechatMaterialSummary) => void
    onRemove: (material: WechatMaterialSummary) => void
    onRetry: () => void
}

export function MaterialImageList({
    materials,
    imageUrls,
    totalCount,
    status,
    error,
    keyword,
    removingId,
    onCopy,
    onOpen,
    onRemove,
    onRetry,
}: MaterialImageListProps): JSX.Element {
    if (status === 'loading') {
        return (
            <div className="flex w-full flex-col gap-2">
                {SKELETON_KEYS.map((key) => (
                    <Skeleton key={key} className="h-16 w-full rounded-xl" />
                ))}
            </div>
        )
    }
    if (status === 'error') {
        return (
            <Empty title="素材列表加载失败" description={error ?? '请稍后重试'}>
                <Button variant="outline" onClick={onRetry}>
                    重试
                </Button>
            </Empty>
        )
    }
    if (totalCount === 0) {
        return (
            <Empty
                icon={Images}
                title="还没有图片素材"
                description="正文里的本地图片在上传图文时会自动传成永久素材；也可以点右下角的「上传图片」，从图库或本地挑一张。"
            />
        )
    }
    if (materials.length === 0) {
        return <p className="text-xs text-muted-foreground">{`没有匹配「${keyword}」的素材`}</p>
    }

    return (
        <ItemGroup className="grid grid-cols-2 gap-2">
            {materials.map((material) => (
                <Item key={material.id} variant="outline">
                    <ItemHeader>
                        <Image
                            src={imageUrls[material.id] ?? ''}
                            alt={material.name}
                            aspect="square"
                            className="w-full"
                        />
                    </ItemHeader>
                    <ItemContent>
                        <ItemTitle className="truncate text-xs">{material.name}</ItemTitle>
                        <ItemDescription className="truncate text-xs">
                            {`${formatMaterialSize(material.sizeBytes)} · ${new Date(material.createdAt).toLocaleDateString()}`}
                        </ItemDescription>
                    </ItemContent>
                    <ItemActions className="justify-between flex-1">
                        <div className="flex items-center gap-1">
                            <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`在内置浏览器预览 ${material.name}`}
                                tooltip="在内置浏览器预览"
                                onClick={() => onOpen(material)}
                            >
                                <ExternalLink />
                            </Button>
                            <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`复制 ${material.name} 的地址`}
                                tooltip="复制图片地址"
                                onClick={() => onCopy(material)}
                            >
                                <Copy />
                            </Button>
                        </div>

                        <DeleteConfirmButton
                            tooltip="删除素材"
                            title={`删除 ${material.name}`}
                            description={`将删除「${material.name}」。已发布文章里引用这张图的正文会失效，删除后无法恢复。`}
                            props={{ disabled: removingId === material.id }}
                            onConfirm={(): void => onRemove(material)}
                        />
                    </ItemActions>
                </Item>
            ))}
        </ItemGroup>
    )
}

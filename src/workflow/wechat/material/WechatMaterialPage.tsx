/**
 * 素材管理页：按「图片 / 图文」分段管理当前账号的公众号永久素材。
 * 复用约定：外壳取 components/AppPage，分段切换取 components/SegmentedRail，
 * 图片段的数据与上传取 hooks/useWechatMaterials（上传面板复用 components/ImagePicker），
 * 图文段的数据与群发取 hooks/useWechatMaterialNews，两段的渲染分别交给 layout/MaterialImageList 与 layout/MaterialNewsList，
 * 二维码与群发确认分别由 layout/MaterialQrcodeDialog、layout/MaterialPublishDialog 承载。
 * 关键约束：本页不发起群发之外的上传——图文必须先由仪表盘公众号图文页「上传到永久素材」，素材库只做发送与预览；
 * 两段各自持有加载/错误态，一段失败不影响另一段；两段都在本地搜索——图片按文件名、图文按首篇文章标题，回查平台更慢且受频率限制；
 * 群发前必须先读到额度，额度用尽时确认按钮直接禁用；进行中的图文只禁用该行，不冻结整页。
 */
import { ImagePlus, Images, Newspaper, RefreshCw, Search } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@components/ui/input-group'
import { Spinner } from '@components/ui/spinner'
import type {
    WechatAccountSummary,
    WechatMaterialNewsQrcodeResult,
    WechatMaterialSummary,
    WechatNewsSummary,
    WechatPublishQuotaResult,
} from '@shared/types/wechat'
import { copyWithToast } from '@shared/utils/clipboard'
import { Alert } from '@webview/components/Alert'
import { AppAction, AppContent, AppHeader, AppMenu, AppPage, AppTitle } from '@webview/components/AppPage'
import { AppSummary } from '@webview/components/AppSummary'
import { Button } from '@webview/components/Button'
import { SegmentedRail, type SegmentedRailItem } from '@webview/components/SegmentedRail'
import { readNewsTitle } from '@webview/dashboard/wechat/utils'
import { MaterialImageList } from './layout/MaterialImageList'
import { MaterialImagePicker } from './layout/MaterialImagePicker'
import { MaterialNewsList } from './layout/MaterialNewsList'
import { MaterialPublishDialog } from './layout/MaterialPublishDialog'
import { MaterialQrcodeDialog } from './layout/MaterialQrcodeDialog'
import { readMaterialTab } from './utils'
import type { MaterialTab } from './utils'
import type { JSX } from 'react'
import { useWechatMaterialNews } from '../hooks/useWechatMaterialNews'
import { useWechatMaterials } from '../hooks/useWechatMaterials'

/** 分段项：图标由页面提供，文案与顺序取自 utils，两段共用同一套分类口径 */
const TAB_ITEMS: readonly SegmentedRailItem<MaterialTab>[] = [
    { value: 'image', label: '图片', icon: Images },
    { value: 'news', label: '图文', icon: Newspaper },
]

interface WechatMaterialPageProps {
    /** 当前账号：由 WorkflowWechat 定位后下发 */
    account: WechatAccountSummary
}

export function WechatMaterialPage({ account }: WechatMaterialPageProps): JSX.Element {
    const {
        materials,
        imageUrls,
        status: imageStatus,
        error: imageError,
        isUploading,
        removingId,
        reload: reloadImages,
        uploadImage,
        removeMaterial,
        openImage,
    } = useWechatMaterials(account.id)
    const {
        news,
        status: newsStatus,
        error: newsError,
        publishProgress,
        publishingId,
        reload: reloadNews,
        publish,
        open,
        loadQrcode,
        loadQuota,
    } = useWechatMaterialNews(account.id)

    const [tab, setTab] = useState<MaterialTab>('image')
    const [keyword, setKeyword] = useState('')
    /** 二维码目标图文：非 null 即打开弹窗，加载器按它绑定 */
    const [qrcodeTarget, setQrcodeTarget] = useState<WechatNewsSummary | null>(null)
    /** 群发目标图文：非 null 即打开确认弹窗 */
    const [publishTarget, setPublishTarget] = useState<WechatNewsSummary | null>(null)
    /** 群发额度：打开确认弹窗时拉取，null 表示仍在读取 */
    const [quota, setQuota] = useState<WechatPublishQuotaResult | null>(null)

    // 搜索在本地做：素材一次最多几百条，请求平台接口反而更慢且受频率限制
    const trimmedKeyword = keyword.trim().toLowerCase()
    const visibleMaterials = useMemo(
        () =>
            trimmedKeyword.length === 0
                ? materials
                : materials.filter((item) => item.name.toLowerCase().includes(trimmedKeyword)),
        [materials, trimmedKeyword],
    )
    const visibleNews = useMemo(
        () =>
            trimmedKeyword.length === 0
                ? news
                : news.filter((item) => readNewsTitle(item).toLowerCase().includes(trimmedKeyword)),
        [news, trimmedKeyword],
    )

    /** 复制图片地址：正文里要手写外链时可以省去去后台翻素材 */
    const handleCopy = useCallback(async (material: WechatMaterialSummary): Promise<void> => {
        await copyWithToast(material.url, '已复制图片地址')
    }, [])

    /** 删除素材：不可撤销，二次确认在 DeleteConfirmButton 内完成 */
    const handleRemove = useCallback(
        (material: WechatMaterialSummary): void => {
            void removeMaterial(material.id)
        },
        [removeMaterial],
    )

    const handleRefresh = useCallback((): void => {
        void (tab === 'image' ? reloadImages() : reloadNews())
    }, [reloadImages, reloadNews, tab])

    /** 打开二维码弹窗：先把目标落到 state，加载器随之重建 */
    const handleRequestQrcode = useCallback((target: WechatNewsSummary): void => {
        setQrcodeTarget(target)
    }, [])

    /** 二维码加载器：绑定当前目标图文，保持引用稳定以免弹窗反复请求 */
    const loadTargetQrcode = useCallback(
        async (): Promise<WechatMaterialNewsQrcodeResult | null> =>
            qrcodeTarget === null ? null : loadQrcode(qrcodeTarget.id),
        [loadQrcode, qrcodeTarget],
    )

    /**
     * 打开群发确认：额度与图文一起呈现，额度读取失败不阻塞后续操作。
     * 关键约束：清空上一次的额度再拉，避免上一条图文的额度短暂串到这一条。
     */
    const handleRequestPublish = useCallback(
        (target: WechatNewsSummary): void => {
            setPublishTarget(target)
            setQuota(null)
            void loadQuota().then((next) => {
                if (next !== null) {
                    setQuota(next)
                }
            })
        },
        [loadQuota],
    )

    /** 确认群发：成功才收起弹窗，失败留在弹窗里展示进度与失败原因 */
    const handleConfirmPublish = useCallback(async (): Promise<void> => {
        if (publishTarget === null) {
            return
        }
        const isPublished = await publish(publishTarget.id)
        if (isPublished) {
            setPublishTarget(null)
        }
    }, [publish, publishTarget])

    const renderBody = (): JSX.Element => {
        if (tab === 'image') {
            return (
                <MaterialImageList
                    materials={visibleMaterials}
                    imageUrls={imageUrls}
                    totalCount={materials.length}
                    status={imageStatus}
                    error={imageError}
                    keyword={keyword.trim()}
                    removingId={removingId}
                    onCopy={(material) => void handleCopy(material)}
                    onRemove={handleRemove}
                    onOpen={(material) => void openImage(material.id)}
                    onRetry={() => void reloadImages()}
                />
            )
        }
        return (
            <MaterialNewsList
                news={visibleNews}
                totalCount={news.length}
                keyword={keyword.trim()}
                status={newsStatus}
                error={newsError}
                publishingId={publishingId}
                onOpen={(target) => void open(target.id)}
                onQrcode={handleRequestQrcode}
                onPublish={handleRequestPublish}
                onRetry={() => void reloadNews()}
            />
        )
    }

    return (
        <>
            <AppPage>
                <AppHeader>
                    <AppTitle>素材管理</AppTitle>
                    <AppAction>
                        <Button variant="ghost" size="icon" aria-label="刷新" tooltip="刷新" onClick={handleRefresh}>
                            <RefreshCw className="size-3.5" />
                        </Button>
                        {tab === 'image' ? (
                            <MaterialImagePicker
                                isUploading={isUploading}
                                onUpload={uploadImage}
                                trigger={
                                    <Button isLoading={isUploading}>
                                        <ImagePlus data-icon="inline-start" />
                                        添加
                                    </Button>
                                }
                            />
                        ) : null}
                    </AppAction>
                    <AppSummary
                        title={account.name}
                        path="wechat"
                        meta={`${String(materials.length)} 张图片 · ${String(news.length)} 篇图文`}
                    />
                    <AppMenu>
                        <SegmentedRail
                            items={TAB_ITEMS}
                            value={tab}
                            onChange={(value) => setTab(readMaterialTab(value))}
                            label="素材分类"
                            variant="outline"
                            isStretched={false}
                        />
                        <InputGroup className="flex-1">
                            <InputGroupAddon align="inline-start">
                                <Search />
                            </InputGroupAddon>
                            <InputGroupInput
                                value={keyword}
                                placeholder={tab === 'image' ? '按文件名筛选' : '按标题筛选'}
                                aria-label={tab === 'image' ? '按文件名筛选素材' : '按标题筛选图文'}
                                onChange={(event) => setKeyword(event.target.value)}
                            />
                        </InputGroup>
                    </AppMenu>
                </AppHeader>
                <AppContent isScrollable>
                    {/* 群发阶段：宿主播报，动作结束后由 hook 清空 */}
                    {tab === 'news' && publishProgress !== null && (
                        <Alert
                            title={publishProgress.message}
                            icon={<Spinner className="size-3" aria-hidden />}
                            className="mb-2 shrink-0"
                        />
                    )}
                    {renderBody()}
                </AppContent>
            </AppPage>

            {qrcodeTarget === null ? null : (
                <MaterialQrcodeDialog
                    key={qrcodeTarget.id}
                    title={readNewsTitle(qrcodeTarget)}
                    load={loadTargetQrcode}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) {
                            setQrcodeTarget(null)
                        }
                    }}
                />
            )}

            {publishTarget === null ? null : (
                <MaterialPublishDialog
                    key={publishTarget.id}
                    news={publishTarget}
                    quota={quota}
                    isPublishing={publishingId === publishTarget.id}
                    progress={publishProgress}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) {
                            setPublishTarget(null)
                        }
                    }}
                    onConfirm={handleConfirmPublish}
                />
            )}
        </>
    )
}

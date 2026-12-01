/**
 * 公众号协议路由：把 wechat/accounts、wechat/account/* 与图文、文章相关方法分发到对应服务。
 * 复用约定：由 DashboardViewProvider 按前缀委托，入参收窄统一在 shared/types/wechat 完成，
 * 本层只做方法名到服务方法的映射，不解析业务字段、不拼装提示文案。
 * 关键约束：方法名与 shared/types/messages 的 HostMethodName 一一对应，新增方法须两侧同时维护；
 * 未登记的方法一律抛错，避免拼错方法名时静默返回空结果。
 */
import {
    isCreateWechatAccountRequest,
    isRemoveWechatAccountRequest,
    isSaveWechatAccountCredentialsRequest,
    isSelectWechatAccountRequest,
    isTestWechatAccountRequest,
    isUpdateWechatAccountRequest,
    isWechatAccountQrcodeRequest,
    isWechatAccountSyncRequest,
    isWechatArticleCoverRequest,
    isWechatArticleCreateRequest,
    isWechatArticleImportRequest,
    isWechatArticleMetaRequest,
    isWechatArticleMoveRequest,
    isWechatArticleOpenRequest,
    isWechatArticleQuickCreateRequest,
    isWechatArticleRemoveRequest,
    isWechatArticleUpdateRequest,
    isWechatNewsCreateRequest,
    isWechatNewsDetailRequest,
    isWechatCommentArticleRequest,
    isWechatCommentListRequest,
    isWechatCommentMarkRequest,
    isWechatCommentRemoveRequest,
    isWechatCommentReplyRequest,
    isWechatCommentSwitchRequest,
    isWechatCoverSourceRequest,
    isWechatFanBlacklistRequest,
    isWechatFanDetailRequest,
    isWechatFanListRequest,
    isWechatFanRemarkRequest,
    isWechatFanSearchRequest,
    isWechatFanSyncRequest,
    isWechatFanSyncStatusRequest,
    isWechatFanTagCreateRequest,
    isWechatFanTagMembersRequest,
    isWechatFanTagRemoveRequest,
    isWechatFanTagRenameRequest,
    isWechatFanTagsRequest,
    isWechatNewsRemoveRequest,
    isWechatNewsMergeRequest,
    isWechatNewsRemoveBatchRequest,
    isWechatNewsRequest,
    isWechatMaterialListRequest,
    isWechatMaterialNewsActionRequest,
    isWechatMaterialNewsListRequest,
    isWechatMaterialOpenRequest,
    isWechatMaterialPreviewRequest,
    isWechatMaterialRemoveRequest,
    isWechatMaterialUploadRequest,
    isWechatMenuRequest,
    isWechatMenuSaveRequest,
    isWechatPublishDraftRequest,
    isWechatPublishQuotaRequest,
    isWechatPublishRequest,
    isWechatStatsQueryRequest,
    isWechatStatsRequest,
} from '@shared/types/wechat'
import type { WechatPublishProgress } from '@shared/types/wechat'
import { isWechatProxyPairRequest, isWechatProxyRevokeRequest, readPairingCode } from '@shared/types/wechatDevice'
import { WECHAT_METHODS } from '@shared/types/wechatMethods'
import type { WechatAccountService } from './accountService'
import type { WechatCommentService } from './commentService'
import type { WechatFanService } from './fanService'
import type { WechatFanSyncService } from './fanSyncService'
import type { WechatFanWriteService } from './fanWriteService'
import type { WechatMaterialNewsService } from './materialNewsService'
import type { WechatMaterialService } from './materialService'
import type { WechatMenuService } from './menuService'
import type { WechatNewsService } from './newsService'
import type { WechatProxyAccess } from './proxyAccess'
import type { WechatPublishService } from './publishService'
import type { WechatQrcodeService } from './qrcodeService'
import type { WechatStatsService } from './statsService'

/**
 * 会切换活跃编辑器的公众号协议：打开正文、新建即打开、导入即打开。
 * 使用方：两个 Provider 处理完请求后立即同步工作流路由事实，使侧栏菜单跟随当前文档。
 */
export const WECHAT_DOCUMENT_METHODS: ReadonlySet<string> = new Set([
    WECHAT_METHODS.articleImport,
    WECHAT_METHODS.articleOpen,
    WECHAT_METHODS.articleQuickCreate,
])

/** 路由依赖：按域注入，新增运营分区时只加字段，不改构造签名 */
export interface WechatRouteDeps {
    accounts: WechatAccountService
    qrcode: WechatQrcodeService
    news: WechatNewsService
    publish: WechatPublishService
    materials: WechatMaterialService
    /** 素材库图文：列表、打开、二维码与群发，全部按账号 + 图文校验归属 */
    materialNews: WechatMaterialNewsService
    menu: WechatMenuService
    fans: WechatFanService
    fanSync: WechatFanSyncService
    fanWrite: WechatFanWriteService
    stats: WechatStatsService
    comments: WechatCommentService
    /** 平台接入：配对、设备列表、吊销与登出，未配置平台基址时由实现给出中文提示 */
    proxy: WechatProxyAccess
    /** 在 VS Code 内置浏览器打开链接：原文跳转由本层取库校验后调用，未注入时该能力整体不可用 */
    openLink?: (url: string) => Promise<void>
}

export class WechatRoutes {
    public constructor(private readonly deps: WechatRouteDeps) {}

    /**
     * 处理公众号协议方法。
     * onProgress 由发起请求的面板提供：草稿与群发会分阶段播报，经该回调投递给自己的 Webview。
     */
    public async handle(
        method: string,
        payload: unknown,
        onProgress?: (progress: WechatPublishProgress) => void,
    ): Promise<unknown> {
        switch (method) {
            case WECHAT_METHODS.accounts:
                return this.deps.accounts.list()
            case WECHAT_METHODS.accountCreate: {
                if (!isCreateWechatAccountRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.accountCreate} 参数非法：名称必填，类型与默认作者须为字符串`)
                }
                return this.deps.accounts.create(payload)
            }
            case WECHAT_METHODS.accountUpdate: {
                if (!isUpdateWechatAccountRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.accountUpdate} 参数非法：id 与名称必填，类型与默认作者须为字符串`)
                }
                return this.deps.accounts.update(payload)
            }
            case WECHAT_METHODS.accountCredentials: {
                if (!isSaveWechatAccountCredentialsRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.accountCredentials} 参数非法：id 与 AppID 必填，AppSecret 缺省表示沿用`,
                    )
                }
                return this.deps.accounts.saveCredentials(payload)
            }
            case WECHAT_METHODS.accountRemove: {
                if (!isRemoveWechatAccountRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.accountRemove} 参数非法：id 须为合法账号标识`)
                }
                return this.deps.accounts.remove(payload.id)
            }
            case WECHAT_METHODS.accountTest: {
                if (!isTestWechatAccountRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.accountTest} 参数非法：id 须为合法账号标识`)
                }
                return this.deps.accounts.test(payload.id)
            }
            case WECHAT_METHODS.accountQrcode: {
                if (!isWechatAccountQrcodeRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.accountQrcode} 参数非法：id 须为合法账号标识`)
                }
                return this.deps.qrcode.get(payload.id)
            }
            case WECHAT_METHODS.accountSelect: {
                if (!isSelectWechatAccountRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.accountSelect} 参数非法：id 须为合法账号标识或 null`)
                }
                return this.deps.accounts.select(payload.id)
            }
            case WECHAT_METHODS.accountSync: {
                if (!isWechatAccountSyncRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.accountSync} 参数非法：id 须为合法账号标识`)
                }
                return this.deps.accounts.sync(payload.id)
            }
            case WECHAT_METHODS.proxyStatus:
                // 只读且无参数：页面进入时查询一次，用于展示配对状态与设备引导
                return this.deps.proxy.status()
            case WECHAT_METHODS.proxyDevices:
                return this.deps.proxy.devices()
            case WECHAT_METHODS.proxyPair: {
                if (!isWechatProxyPairRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.proxyPair} 参数非法：配对码须为 8 位字母数字，设备名须为 1~40 字符`,
                    )
                }
                return this.deps.proxy.pair({
                    pairingCode: readPairingCode(payload.pairingCode),
                    deviceName: payload.deviceName.trim(),
                })
            }
            case WECHAT_METHODS.proxyRevoke: {
                if (!isWechatProxyRevokeRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.proxyRevoke} 参数非法：clientId 须为云端签发的设备标识`)
                }
                return this.deps.proxy.revoke(payload.clientId)
            }
            case WECHAT_METHODS.proxyLogout:
                return this.deps.proxy.logout()
            case WECHAT_METHODS.news: {
                if (!isWechatNewsRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.news} 参数非法：accountId 须为合法账号标识或 null`)
                }
                return this.deps.news.list(payload.accountId)
            }
            case WECHAT_METHODS.newsMerge: {
                if (!isWechatNewsMergeRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.newsMerge} 参数非法：ids 须为 1~20 个合法图文标识，targetId 须合法且不在 ids 内`,
                    )
                }
                return this.deps.news.merge(payload)
            }
            case WECHAT_METHODS.newsRemoveBatch: {
                if (!isWechatNewsRemoveBatchRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.newsRemoveBatch} 参数非法：ids 须为 1~50 个合法图文标识`)
                }
                return this.deps.news.removeMany(payload.ids)
            }
            case WECHAT_METHODS.newsCreate: {
                if (!isWechatNewsCreateRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.newsCreate} 参数非法：accountId 须合法，title 为可选字符串`)
                }
                return this.deps.news.create(payload)
            }
            case WECHAT_METHODS.newsDetail: {
                if (!isWechatNewsDetailRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.newsDetail} 参数非法：id 须为合法图文标识`)
                }
                return this.deps.news.detail(payload.id)
            }
            case WECHAT_METHODS.newsRemove: {
                if (!isWechatNewsRemoveRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.newsRemove} 参数非法：id 须为合法图文标识`)
                }
                return this.deps.news.remove(payload.id)
            }
            case WECHAT_METHODS.newsPublishDraft: {
                if (!isWechatPublishDraftRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.newsPublishDraft} 参数非法：newsId 须为合法图文标识`)
                }
                return this.deps.publish.publishDraft(payload.newsId, onProgress)
            }
            case WECHAT_METHODS.newsPublish: {
                if (!isWechatPublishRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.newsPublish} 参数非法：newsId 须为合法图文标识`)
                }
                return this.deps.publish.publish(payload.newsId, onProgress)
            }
            case WECHAT_METHODS.tasks:
                // 进行中任务只读且无参数：任意页面进入时查询一次，用于展示「现在在跑什么」
                return this.deps.publish.listTasks()
            case WECHAT_METHODS.publishQuota: {
                if (!isWechatPublishQuotaRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.publishQuota} 参数非法：accountId 须为合法账号标识`)
                }
                return this.deps.publish.quota(payload.accountId)
            }
            case WECHAT_METHODS.articleCreate: {
                if (!isWechatArticleCreateRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.articleCreate} 参数非法：newsId 与标题必填，正文不得超长`)
                }
                return this.deps.news.createArticle(payload)
            }
            case WECHAT_METHODS.articleUpdate: {
                if (!isWechatArticleUpdateRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.articleUpdate} 参数非法：id 与标题必填，正文不得超长`)
                }
                return this.deps.news.updateArticle(payload)
            }
            case WECHAT_METHODS.articleRemove: {
                if (!isWechatArticleRemoveRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.articleRemove} 参数非法：id 须为合法文章标识`)
                }
                return this.deps.news.removeArticle(payload.id)
            }
            case WECHAT_METHODS.articleImport: {
                if (!isWechatArticleImportRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.articleImport} 参数非法：newsId 须合法，sourceKind 须为 note 或 press`,
                    )
                }
                return this.deps.news.importArticle(payload)
            }
            case WECHAT_METHODS.articleQuickCreate: {
                if (!isWechatArticleQuickCreateRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.articleQuickCreate} 参数非法：newsId 须为合法图文标识`)
                }
                return this.deps.news.quickCreateArticle(payload.newsId)
            }
            case WECHAT_METHODS.articleOpen: {
                if (!isWechatArticleOpenRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.articleOpen} 参数非法：id 须为合法文章标识`)
                }
                return this.deps.news.openArticle(payload.id)
            }
            case WECHAT_METHODS.articleMeta: {
                if (!isWechatArticleMetaRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.articleMeta} 参数非法：id 必填，标题给出时须非空，封面与留言开关须为合法类型`,
                    )
                }
                return this.deps.news.updateArticleMeta(payload)
            }
            case WECHAT_METHODS.articleMove: {
                if (!isWechatArticleMoveRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.articleMove} 参数非法：id 须合法，direction 只接受 up 或 down`)
                }
                return this.deps.news.moveArticle(payload)
            }
            case WECHAT_METHODS.articleCover: {
                if (!isWechatArticleCoverRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.articleCover} 参数非法：id 须合法，dataUrl 须为 jpeg/png 的 base64 内联图`,
                    )
                }
                return this.deps.news.saveArticleCover(payload)
            }
            case WECHAT_METHODS.coverPick:
                return this.deps.news.pickCover()
            case WECHAT_METHODS.coverSource: {
                if (!isWechatCoverSourceRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.coverSource} 参数非法：path 须为非空路径`)
                }
                return this.deps.news.readCoverSource(payload)
            }
            case WECHAT_METHODS.materialList: {
                if (!isWechatMaterialListRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.materialList} 参数非法：accountId 须为合法账号标识`)
                }
                return this.deps.materials.list(payload.accountId)
            }
            case WECHAT_METHODS.materialRemove: {
                if (!isWechatMaterialRemoveRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.materialRemove} 参数非法：accountId 与 id 须为合法标识`)
                }
                return this.deps.materials.remove(payload.accountId, payload.id)
            }
            case WECHAT_METHODS.materialUpload: {
                if (!isWechatMaterialUploadRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.materialUpload} 参数非法：accountId 须合法，path 须为非空路径`)
                }
                return this.deps.materials.uploadByPath(payload.accountId, payload.path)
            }
            case WECHAT_METHODS.materialPreview: {
                if (!isWechatMaterialPreviewRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.materialPreview} 参数非法：accountId 须合法，ids 须为 1-20 条素材 id`,
                    )
                }
                return this.deps.materials.previewImages(payload.accountId, payload.ids)
            }
            case WECHAT_METHODS.materialOpen: {
                if (!isWechatMaterialOpenRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.materialOpen} 参数非法：accountId 与 id 须为合法标识`)
                }
                return this.deps.materials.open(payload.accountId, payload.id)
            }
            case WECHAT_METHODS.materialNewsList: {
                if (!isWechatMaterialNewsListRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.materialNewsList} 参数非法：accountId 须为合法账号标识`)
                }
                return this.deps.materialNews.list(payload.accountId)
            }
            case WECHAT_METHODS.materialNewsOpen: {
                if (!isWechatMaterialNewsActionRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.materialNewsOpen} 参数非法：accountId 与 newsId 须为合法标识`)
                }
                return this.deps.materialNews.open(payload.accountId, payload.newsId)
            }
            case WECHAT_METHODS.materialNewsQrcode: {
                if (!isWechatMaterialNewsActionRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.materialNewsQrcode} 参数非法：accountId 与 newsId 须为合法标识`)
                }
                return this.deps.materialNews.qrcode(payload.accountId, payload.newsId)
            }
            case WECHAT_METHODS.materialNewsPublish: {
                if (!isWechatMaterialNewsActionRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.materialNewsPublish} 参数非法：accountId 与 newsId 须为合法标识`)
                }
                return this.deps.materialNews.publish(payload.accountId, payload.newsId, onProgress)
            }
            case WECHAT_METHODS.menuGet: {
                if (!isWechatMenuRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.menuGet} 参数非法：accountId 须为合法账号标识`)
                }
                return this.deps.menu.get(payload.accountId)
            }
            case WECHAT_METHODS.menuSave: {
                if (!isWechatMenuSaveRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.menuSave} 参数非法：accountId 须合法，buttons 须为数组`)
                }
                return this.deps.menu.save(payload)
            }
            case WECHAT_METHODS.menuSaveDraft: {
                if (!isWechatMenuSaveRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.menuSaveDraft} 参数非法：accountId 须合法，buttons 须为数组`)
                }
                this.deps.menu.saveDraft(payload.accountId, payload.buttons)
                return undefined
            }
            case WECHAT_METHODS.menuDelete: {
                if (!isWechatMenuRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.menuDelete} 参数非法：accountId 须为合法账号标识`)
                }
                return this.deps.menu.remove(payload.accountId)
            }
            case WECHAT_METHODS.fansList: {
                if (!isWechatFanListRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.fansList} 参数非法：accountId 须合法，nextOpenid 为可选字符串`)
                }
                return this.deps.fans.list(payload)
            }
            case WECHAT_METHODS.tags: {
                if (!isWechatFanTagsRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.tags} 参数非法：accountId 须为合法账号标识`)
                }
                return this.deps.fans.tags(payload.accountId)
            }
            case WECHAT_METHODS.fansSearch: {
                if (!isWechatFanSearchRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.fansSearch} 参数非法：筛选字段与分页值须合法`)
                }
                return this.deps.fans.search(payload)
            }
            case WECHAT_METHODS.fansDetail: {
                if (!isWechatFanDetailRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.fansDetail} 参数非法：accountId 与 openid 须合法`)
                }
                return this.deps.fans.detail(payload)
            }
            case WECHAT_METHODS.fansSync: {
                if (!isWechatFanSyncRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.fansSync} 参数非法：accountId 须合法，taskId 为可选字符串`)
                }
                return this.deps.fanSync.sync(payload)
            }
            case WECHAT_METHODS.fansSyncStatus: {
                if (!isWechatFanSyncStatusRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.fansSyncStatus} 参数非法：accountId 须合法，taskId 为可选字符串`)
                }
                return this.deps.fans.syncStatus(payload)
            }
            case WECHAT_METHODS.tagCreate: {
                if (!isWechatFanTagCreateRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.tagCreate} 参数非法：accountId 须合法，标签名 1~30 字符`)
                }
                return this.deps.fanWrite.createTag(payload)
            }
            case WECHAT_METHODS.tagRename: {
                if (!isWechatFanTagRenameRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.tagRename} 参数非法：id 须正整数，标签名 1~30 字符`)
                }
                return this.deps.fanWrite.renameTag(payload)
            }
            case WECHAT_METHODS.tagRemove: {
                if (!isWechatFanTagRemoveRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.tagRemove} 参数非法：id 须为正整数`)
                }
                return this.deps.fanWrite.removeTag(payload)
            }
            case WECHAT_METHODS.tagMembers: {
                if (!isWechatFanTagMembersRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.tagMembers} 参数非法：openids 须为 1~100 个，action 只接受 add / remove`,
                    )
                }
                return this.deps.fanWrite.tagMembers(payload)
            }
            case WECHAT_METHODS.fansRemark: {
                if (!isWechatFanRemarkRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.fansRemark} 参数非法：openid 须合法，备注不超过 30 字符`)
                }
                return this.deps.fanWrite.remark(payload)
            }
            case WECHAT_METHODS.fansBlacklist: {
                if (!isWechatFanBlacklistRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.fansBlacklist} 参数非法：openids 须为 1~100 个，action 只接受 block / unblock`,
                    )
                }
                return this.deps.fanWrite.blacklist(payload)
            }
            case WECHAT_METHODS.statsOverview: {
                if (!isWechatStatsRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.statsOverview} 参数非法：accountId 须合法，days 只接受 7 / 15 / 30`,
                    )
                }
                return this.deps.stats.overview(payload)
            }
            case WECHAT_METHODS.statsQuery: {
                if (!isWechatStatsQueryRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.statsQuery} 参数非法：accountId、维度与视图须匹配，日期须有序且跨度不超过 30 天`,
                    )
                }
                return this.deps.stats.query(payload)
            }
            case WECHAT_METHODS.commentArticle: {
                if (!isWechatCommentArticleRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.commentArticle} 参数非法：accountId 与 newsId 均须合法`)
                }
                const articleUrl = this.deps.comments.readArticleUrl(payload)
                const openLink = this.deps.openLink
                if (openLink === undefined) {
                    throw new Error('当前宿主不支持在内置浏览器打开链接')
                }
                await openLink(articleUrl)
                return { opened: true }
            }
            case WECHAT_METHODS.commentSwitch: {
                if (!isWechatCommentSwitchRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.commentSwitch} 参数非法：目标须合法且 enabled 须为布尔值`)
                }
                return this.deps.comments.switchComment(payload)
            }
            case WECHAT_METHODS.commentList: {
                if (!isWechatCommentListRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.commentList} 参数非法：accountId、newsId、sortIndex 均须合法`)
                }
                return this.deps.comments.list(payload)
            }
            case WECHAT_METHODS.commentReply: {
                if (!isWechatCommentReplyRequest(payload)) {
                    throw new Error(
                        `${WECHAT_METHODS.commentReply} 参数非法：留言 id 须合法，内容不能为空且不超过 300 字`,
                    )
                }
                return this.deps.comments.reply(payload)
            }
            case WECHAT_METHODS.commentMark: {
                if (!isWechatCommentMarkRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.commentMark} 参数非法：留言 id 须合法，elected 须为布尔值`)
                }
                return this.deps.comments.mark(payload)
            }
            case WECHAT_METHODS.commentRemove: {
                if (!isWechatCommentRemoveRequest(payload)) {
                    throw new Error(`${WECHAT_METHODS.commentRemove} 参数非法：留言 id 须合法`)
                }
                return this.deps.comments.remove(payload)
            }
            default:
                throw new Error(`未知的公众号协议方法：${method}`)
        }
    }
}

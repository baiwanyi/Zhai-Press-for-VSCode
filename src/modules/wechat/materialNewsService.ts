/**
 * 素材库图文服务：为素材管理页提供永久素材图文的列表、打开、二维码与群发入口。
 * 复用约定：列表与摘要组装复用 issueService（与仪表盘图文页同一份口径），群发委托 publishService，
 * 打开统一走宿主注入的内置浏览器回调，二维码由 urlQrcode 生成，本层不重复实现这些能力；
 * 预览链接按草稿 media_id 实时从平台草稿列表读取，Token 走 accountToken。
 * 关键约束：素材库只收「已上传」的图文——没有 media_id 的草稿不属于平台素材库，不能在此群发；
 * 每个动作都按账号 + 图文成对校验归属，避免用 B 账号的凭据操作 A 账号的图文；
 * 打开优先用带 tempkey 的临时预览链接（有时效，不缓存），取不到再回落永久链接或公众号后台；
 * 二维码仍只认群发后的 article_url，未群发的直接拒绝；
 * 群发不可撤销且受额度限制，前置校验统一交给 publishService，本层不重复判断。
 */
import type {
    WechatMaterialNewsOpenResult,
    WechatMaterialNewsQrcodeResult,
    WechatNewsSummary,
    WechatPublishProgress,
    WechatPublishResult,
} from '@shared/types/wechat'
import { requireWechatToken } from './accountToken'
import { findWechatIssue } from './db/issueRepository'
import { WECHAT_MP_URL } from './endpoints'
import { fetchDraftPreviewUrl } from './openapi'
import { renderUrlQrcode } from './urlQrcode'
import type { WechatTokenAccessDeps } from './accountToken'
import type { WechatIssueRow } from './db/issueRepository'
import type { WechatIssueService } from './issueService'
import type { WechatPublishService } from './publishService'

/** 服务依赖：图文摘要、群发与内置浏览器打开都由外部能力提供，Token 用于实时取草稿预览链接 */
export interface WechatMaterialNewsServiceDeps extends WechatTokenAccessDeps {
    issues: WechatIssueService
    publish: WechatPublishService
    /** 在 VS Code 内置浏览器打开固定地址：只接受宿主常量与平台返回的预览链接 */
    openLink: (url: string) => Promise<void>
}

export class WechatMaterialNewsService {
    public constructor(private readonly deps: WechatMaterialNewsServiceDeps) {}

    /**
     * 列出账号的永久素材图文：只保留已上传素材库的记录。
     * 关键约束：状态口径与仪表盘一致（uploaded 即内容已进平台素材库），
     * 上传失败与未上传的草稿仍留在仪表盘，避免同一份图文在两处各显示一次。
     */
    public list(accountId: string): WechatNewsSummary[] {
        return this.deps.issues.list(accountId).filter((news) => news.status === 'uploaded')
    }

    /**
     * 群发素材库里的图文：额度、主体权限与重复群发校验全部由发布服务承担。
     * 关键约束：本层只做归属校验——群发不可撤销，任何绕过界面直接调协议的行为都必须先过这一关。
     */
    public async publish(
        accountId: string,
        issueId: string,
        onProgress?: (progress: WechatPublishProgress) => void,
    ): Promise<WechatPublishResult> {
        this.requireIssue(accountId, issueId)
        return this.deps.publish.publish(issueId, onProgress)
    }

    /**
     * 在 VS Code 内置浏览器打开图文：优先用草稿的临时预览链接，其次文章永久链接，最后公众号后台。
     * 关键约束：临时链接带时效且每次实时拉取——缓存会让过期地址被反复打开；
     * 平台接口失败按真实原因抛出，只有确实取不到预览链接时才回落，避免把失败伪装成正常打开。
     */
    public async open(accountId: string, issueId: string): Promise<WechatMaterialNewsOpenResult> {
        const issue = this.requireIssue(accountId, issueId)
        if (issue.media_id !== null && issue.media_id.length > 0) {
            const { accessToken } = await requireWechatToken(this.deps, accountId)
            const lookup = await fetchDraftPreviewUrl(accessToken, issue.media_id)
            if (lookup.url !== null) {
                await this.deps.openLink(lookup.url)
                return { opened: true, target: 'preview' }
            }
            if (lookup.rawUrl === null) {
                throw new Error('草稿箱与永久素材里都没有这篇图文的预览地址，可能已被删除')
            }
            throw new Error(`平台返回的预览地址不是微信官方域名：${lookup.rawUrl.slice(0, 120)}`)
        }
        const articleUrl = readArticleUrl(issue)
        if (articleUrl === null) {
            await this.deps.openLink(WECHAT_MP_URL)
            return { opened: true, target: 'backend' }
        }
        await this.deps.openLink(articleUrl)
        return { opened: true, target: 'article' }
    }

    /**
     * 生成图文二维码：内容固定为文章永久链接。
     * 关键约束：未群发的图文没有可扫码地址，直接拒绝并给出可执行提示，不生成指向后台的二维码。
     */
    public async qrcode(accountId: string, issueId: string): Promise<WechatMaterialNewsQrcodeResult> {
        const issue = this.requireIssue(accountId, issueId)
        const articleUrl = readArticleUrl(issue)
        if (articleUrl === null) {
            throw new Error('这篇图文还没有群发成功，暂时没有可扫码的文章地址')
        }
        const dataUrl = await renderUrlQrcode(articleUrl)
        return { dataUrl, url: articleUrl }
    }

    /** 按账号 + 图文定位：不存在与跨账号访问给同一条可执行提示，不泄露其它账号的图文是否存在 */
    private requireIssue(accountId: string, issueId: string): WechatIssueRow {
        const issue = findWechatIssue(this.deps.db, issueId)
        if (issue === null) {
            throw new Error('图文不存在，可能已被删除')
        }
        if (issue.account_id !== accountId) {
            throw new Error('该图文不属于当前公众号账号')
        }
        return issue
    }
}

/** 读取文章永久链接：空串与缺省同义，都表示尚未群发成功 */
function readArticleUrl(issue: WechatIssueRow): string | null {
    const url = issue.article_url
    return url === null || url.length === 0 ? null : url
}

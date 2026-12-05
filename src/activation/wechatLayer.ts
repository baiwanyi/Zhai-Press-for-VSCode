/**
 * 公众号层装配：把 wechat.db、密钥、Token 缓存、各业务服务与路由收成一份依赖包。
 * 复用约定：鉴权失败统一经 createWechatAuthFailureHandler 落库，再用 EventEmitter 广播给两个面板，
 * 订阅方不必在装配完成后手工登记回调；图文服务复用索引库做导入源校验，
 * 文章删除移入统一回收站，其恢复策略在本层随 wechat.db 一起注册。
 * 关键约束：库必须在此刻打开——历史状态迁移要先于任何业务读写完成，惰性打开会让迁移时机
 * 随面板打开漂移；本层创建的监听、广播器一律登记到 context.subscriptions。
 */
import * as vscode from 'vscode'
import { runWithLoggedFailure } from '@modules/common/asyncTask'
import { resolveStorageRoot } from '@modules/common/config'
import { openInSimpleBrowser } from '@modules/common/simpleBrowser'
import type { TrashStore } from '@modules/common/trash/trashStore'
import { WechatAccountService } from '@modules/wechat/accountService'
import { createWechatAuthFailureHandler, type WechatAuthFailureListener } from '@modules/wechat/authFailureHandler'
import { configureWechatProxy } from '@modules/wechat/client'
import { WechatCommentService } from '@modules/wechat/commentService'
import { openWechatDatabase } from '@modules/wechat/db/connection'
import { WechatFanService } from '@modules/wechat/fanService'
import { WechatFanSyncService } from '@modules/wechat/fanSyncService'
import { WechatFanWriteService } from '@modules/wechat/fanWriteService'
import { WechatMaterialNewsService } from '@modules/wechat/materialNewsService'
import { WechatMaterialService } from '@modules/wechat/materialService'
import { WechatMenuService } from '@modules/wechat/menuService'
import { WechatNewsRenameService } from '@modules/wechat/newsRenameService'
import { WechatNewsService } from '@modules/wechat/newsService'
import { createWechatAccountCredentialTransport } from '@modules/wechat/proxyAccountCredentials'
import { createWechatAccountSyncTransport } from '@modules/wechat/proxyAccountSync'
import type { OperationIdStore } from '@modules/wechat/proxyIdempotency'
import { ProxyInvoker } from '@modules/wechat/proxyInvoke'
import { WechatPublishService } from '@modules/wechat/publishService'
import type { PushSnapshotWriter } from '@modules/wechat/publishService'
import { WechatQrcodeService } from '@modules/wechat/qrcodeService'
import { WechatStatsService } from '@modules/wechat/statsService'
import { WechatTokenService } from '@modules/wechat/tokenService'
import { WechatRoutes } from '@modules/wechat/wechatRoutes'
import { WECHAT_ARTICLE_TRASH_KIND, createWechatArticleTrashRestorer } from '@modules/wechat/wechatTrash'
import type { WechatAccountAuthFailureEvent, WechatNewsChangedEvent } from '@shared/types/wechat'
import { getDeviceAuthSession } from './deviceAuthLayer'
import type Database from 'better-sqlite3'

/** 装配依赖：公众号层只依赖扩展上下文、缓存目录、索引库与推送留底能力 */
export interface WechatLayerDeps {
    context: vscode.ExtensionContext
    cacheRoot: vscode.Uri
    /** 索引库：图文服务据此校验导入源路径确属已索引文件 */
    indexDb: Database.Database
    /** 统一回收站：文章删除时移入，恢复策略由本层注册 */
    trash: TrashStore
    /** 推送留底：群发成功后按文章正文各留一版文档快照，未注入时不留底 */
    snapshot?: PushSnapshotWriter
    /** 账号删除后的会话清理：由扩展入口注入，把该账号的会话归入通用对话并返回条数 */
    onAccountRemoved?: (appId: string) => number
}

/** 装配产物：路由交给面板，鉴权失效广播交给两个面板订阅，补同步回调交给云开发层 */
export interface WechatLayer {
    routes: WechatRoutes
    onAuthFailure: (listener: WechatAuthFailureListener) => vscode.Disposable
    /** 图文内容变更广播：文章标题在编辑器里改过并保存，面板据此重拉列表 */
    onNewsChanged: (listener: (event: WechatNewsChangedEvent) => void) => vscode.Disposable
    /** 绑定成功后补同步公众号账号：由扩展入口注入云开发层作为 onPaired 回调 */
    syncAccountsAfterPairing: () => Promise<{ synced: number; failed: number }>
}

/** 操作 ID 存储：写 globalState（非敏感），用于保证同一业务操作重试时幂等键稳定 */
function createOperationIdStore(state: vscode.Memento): OperationIdStore {
    const prefix = 'zhai.wechat.operationId.'
    return {
        read: (key: string): Promise<string | null> => Promise.resolve(state.get<string>(`${prefix}${key}`) ?? null),
        write: (key: string, value: string): Promise<void> =>
            Promise.resolve(state.update(`${prefix}${key}`, value)),
    }
}

/**
 * 装配公众号传输：设备会话由 cloudbaseLayer 创建，本函数只把会话接到公众号业务入口。
 * 复用约定：会话生命周期由 deviceAuthLayer 维护，公众号只消费当前会话。
 * 关键约束：环境 ID 为空时不注入，让 client 给出「尚未配置云开发环境」的明确提示。
 */
function applyWechatProxyTransport(context: vscode.ExtensionContext): void {
    const session = getDeviceAuthSession()
    if (session === null) return
    const invoker = new ProxyInvoker({ session, operationIdStore: createOperationIdStore(context.globalState) })
    configureWechatProxy({ invoke: (request) => invoker.invoke(request) })
}

/** 装配公众号层：打开库、串起账号 / 图文 / 素材 / 发布与四个运营服务 */
export function assembleWechatLayer(deps: WechatLayerDeps): WechatLayer {
    const { context, cacheRoot, indexDb, trash, snapshot, onAccountRemoved } = deps
    const wechatDb = openWechatDatabase(cacheRoot)
    context.subscriptions.push({ dispose: () => wechatDb.close() })
    // 鉴权失败的广播出口：面板拿到本层后订阅（账号测试、素材上传、草稿提交与群发都经过它）
    const authFailure = new vscode.EventEmitter<WechatAccountAuthFailureEvent>()
    context.subscriptions.push(authFailure)
    const tokens = new WechatTokenService({
        onAuthFailure: createWechatAuthFailureHandler({
            db: wechatDb,
            broadcast: (event): void => authFailure.fire(event),
        }),
    })
    // 云开发服务器装配：公众号请求全部经它转发，客户端不再持有 AppSecret、不再换取 access_token
    // 会话由 cloudbaseLayer 装配；环境 ID 变更时该层重建会话，这里重新绑定 Invoker 以指向新会话
    applyWechatProxyTransport(context)
    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration('zhai.cloudbase.envId')) {
                applyWechatProxyTransport(context)
            }
        }),
    )
    const accounts = new WechatAccountService({
        db: wechatDb,
        tokens,
        state: context.globalState,
        // 账号保存后自动同步至云开发服务器：平台基址未配置时由传输层给出可重试的中文提示
        syncTransport: createWechatAccountSyncTransport(() => getDeviceAuthSession()),
        credentialTransport: createWechatAccountCredentialTransport(() => getDeviceAuthSession()),
        onAccountRemoved,
    })
    /**
     * 绑定成功后补同步：绑定前没有会话，账号同步必然失败，配对成功后把已配置别名的账号补一次。
     * 关键约束：逐账号串行执行，避免并发刷新会话互相抢占；单个失败只计数，不中断其余账号。
     */
    const syncAccountsAfterPairing = async (): Promise<{ synced: number; failed: number }> => {
        const { accounts: rows } = await accounts.list()
        let synced = 0
        let failed = 0
        for (const item of rows) {
            if (item.appId.length === 0) {
                continue
            }
            try {
                const result = await accounts.sync(item.id)
                if (result.account.syncStatus === 'synced') {
                    synced += 1
                } else {
                    failed += 1
                }
            } catch {
                failed += 1
            }
        }
        return { synced, failed }
    }
    // 图文服务复用索引库做导入源校验：路径先回查 files 表，再读盘，前端无法指定任意文件；
    // 删除文章时把正文与元信息快照移入统一回收站，恢复策略在本层注册（需要 wechat.db）
    const news = new WechatNewsService({ db: wechatDb, indexDb, trash })
    // 一次性清理旧格式图文：库记录同步删除，磁盘目录异步跟进，幂等且失败只记日志
    void news.purgeLegacy().catch(() => undefined)
    // 图文变更的广播出口：保存后标题或文件名变了，两个面板据此重拉列表让卡片标题跟上；
    // 回收站恢复文章同样经这条通道通知，面板不必等切换页面才看到还原后的内容
    const newsChanged = new vscode.EventEmitter<string>()
    context.subscriptions.push(newsChanged)
    trash.registerRestorer(
        WECHAT_ARTICLE_TRASH_KIND,
        createWechatArticleTrashRestorer(wechatDb, (newsId) => newsChanged.fire(newsId)),
    )
    // 图文文章与笔记同构：保存时让 md 文件名跟随正文一级标题，同步 wechat.db 的 title 与 file_path；
    // 宿主经 workspace.fs 的写入不产生保存事件，两条通道不会互相触发
    const newsRename = new WechatNewsRenameService(wechatDb, (newsId): void => newsChanged.fire(newsId))
    context.subscriptions.push(
        vscode.workspace.onDidSaveTextDocument((document) => {
            runWithLoggedFailure((): Promise<void> => newsRename.handleSave(document), '公众号文章重命名处理异常')
        }),
    )
    // 原文、素材图与图文的跳转：地址由业务层从库中取并过白名单，统一在 VS Code 内置浏览器打开，不跳出编辑器
    const openLink = async (url: string): Promise<void> => {
        if (!(await openInSimpleBrowser(url))) {
            throw new Error('无法在 VS Code 内置浏览器打开链接')
        }
    }
    // 素材服务按存储根解析本地图片：存储根可随配置变更，故用函数惰性取值
    const materials = new WechatMaterialService({
        db: wechatDb,
        tokens,
        openLink,
        resolveRoot: (): string => resolveStorageRoot().fsPath,
    })
    const publish = new WechatPublishService({
        db: wechatDb,
        tokens,
        materials,
        news,
        snapshot,
    })
    // 四个运营服务只依赖账号表与 Token 缓存，共用同一组依赖
    const tokenDeps = { db: wechatDb, tokens }
    // 素材库图文：列表与摘要复用图文服务，群发复用发布服务，本层只补打开与二维码
    const materialNews = new WechatMaterialNewsService({
        db: wechatDb,
        tokens,
        news,
        publish,
        openLink,
    })
    // 两个面板共用同一份公众号路由：仪表盘发起账号与图文动作，工作流面板发起运营分区请求
    const routes = new WechatRoutes({
        accounts,
        qrcode: new WechatQrcodeService(tokenDeps),
        news,
        publish,
        materials,
        materialNews,
        menu: new WechatMenuService(tokenDeps, wechatDb),
        fans: new WechatFanService(tokenDeps),
        fanSync: new WechatFanSyncService(tokenDeps),
        fanWrite: new WechatFanWriteService(tokenDeps),
        stats: new WechatStatsService(tokenDeps),
        comments: new WechatCommentService(tokenDeps),
        openLink,
    })
    return {
        routes,
        onAuthFailure: (listener: WechatAuthFailureListener): vscode.Disposable => authFailure.event(listener),
        onNewsChanged: (listener: (event: WechatNewsChangedEvent) => void): vscode.Disposable =>
            newsChanged.event((newsId): void => listener({ kind: 'newsChanged', newsId })),
        syncAccountsAfterPairing,
    }
}

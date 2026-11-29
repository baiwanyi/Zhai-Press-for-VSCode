/**
 * 公众号层装配：把 wechat.db、密钥、Token 缓存、各业务服务与路由收成一份依赖包。
 * 复用约定：鉴权失败统一经 createWechatAuthFailureHandler 落库，再用 EventEmitter 广播给两个面板，
 * 订阅方不必在装配完成后手工登记回调；图文服务复用索引库做导入源校验。
 * 关键约束：库必须在此刻打开——历史状态迁移要先于任何业务读写完成，惰性打开会让迁移时机
 * 随面板打开漂移；本层创建的监听、广播器一律登记到 context.subscriptions。
 */
import * as vscode from 'vscode'
import { runWithLoggedFailure } from '@modules/common/asyncTask'
import { resolveStorageRoot } from '@modules/common/config'
import { openInSimpleBrowser } from '@modules/common/simpleBrowser'
import { WechatAccountService } from '@modules/wechat/accountService'
import { createWechatAuthFailureHandler, type WechatAuthFailureListener } from '@modules/wechat/authFailureHandler'
import { WechatCommentService } from '@modules/wechat/commentService'
import { createWechatSecretStore } from '@modules/wechat/credentials'
import { openWechatDatabase } from '@modules/wechat/db/connection'
import { WechatFanService } from '@modules/wechat/fanService'
import { WechatFanSyncService } from '@modules/wechat/fanSyncService'
import { WechatFanWriteService } from '@modules/wechat/fanWriteService'
import { WechatIssueRenameService } from '@modules/wechat/issueRenameService'
import { WechatIssueService } from '@modules/wechat/issueService'
import { WechatMaterialNewsService } from '@modules/wechat/materialNewsService'
import { WechatMaterialService } from '@modules/wechat/materialService'
import { WechatMenuService } from '@modules/wechat/menuService'
import { WechatPublishService } from '@modules/wechat/publishService'
import type { PushSnapshotWriter } from '@modules/wechat/publishService'
import { WechatQrcodeService } from '@modules/wechat/qrcodeService'
import { WechatStatsService } from '@modules/wechat/statsService'
import { WechatTokenService } from '@modules/wechat/tokenService'
import { WechatRoutes } from '@modules/wechat/wechatRoutes'
import type { WechatAccountAuthFailureEvent } from '@shared/types/wechat'
import type Database from 'better-sqlite3'

/** 装配依赖：公众号层只依赖扩展上下文、缓存目录、索引库与推送留底能力 */
export interface WechatLayerDeps {
    context: vscode.ExtensionContext
    cacheRoot: vscode.Uri
    /** 索引库：批次服务据此校验导入源路径确属已索引文件 */
    indexDb: Database.Database
    /** 推送留底：群发成功后按文章正文各留一版文档快照，未注入时不留底 */
    snapshot?: PushSnapshotWriter
    /** 账号删除后的会话清理：由扩展入口注入，把该账号的会话归入通用对话并返回条数 */
    onAccountRemoved?: (appId: string) => number
}

/** 装配产物：路由交给面板，鉴权失效广播交给两个面板订阅 */
export interface WechatLayer {
    routes: WechatRoutes
    onAuthFailure: (listener: WechatAuthFailureListener) => vscode.Disposable
}

/** 装配公众号层：打开库、串起账号 / 图文 / 素材 / 发布与四个运营服务 */
export function assembleWechatLayer(deps: WechatLayerDeps): WechatLayer {
    const { context, cacheRoot, indexDb, snapshot, onAccountRemoved } = deps
    const wechatDb = openWechatDatabase(cacheRoot)
    context.subscriptions.push({ dispose: () => wechatDb.close() })
    // 密钥与 Token 缓存全模块共用一份：账号鉴权与素材上传走同一把 Token，避免各自刷新互相失效
    const secrets = createWechatSecretStore(context.secrets)
    // 鉴权失败的广播出口：面板拿到本层后订阅（账号测试、素材上传、草稿提交与群发都经过它）
    const authFailure = new vscode.EventEmitter<WechatAccountAuthFailureEvent>()
    context.subscriptions.push(authFailure)
    const tokens = new WechatTokenService({
        onAuthFailure: createWechatAuthFailureHandler({
            db: wechatDb,
            broadcast: (event): void => authFailure.fire(event),
        }),
    })
    const accounts = new WechatAccountService({
        db: wechatDb,
        secrets,
        tokens,
        state: context.globalState,
        onAccountRemoved,
    })
    // 批次服务复用索引库做导入源校验：路径先回查 files 表，再读盘，前端无法指定任意文件
    const issues = new WechatIssueService({ db: wechatDb, indexDb })
    // 批次文章与笔记同构：保存时让 md 文件名跟随正文一级标题，同步 wechat.db 的 title 与 file_path；
    // 宿主经 workspace.fs 的写入不产生保存事件，两条通道不会互相触发
    const issueRename = new WechatIssueRenameService(wechatDb)
    context.subscriptions.push(
        vscode.workspace.onDidSaveTextDocument((document) => {
            runWithLoggedFailure((): Promise<void> => issueRename.handleSave(document), '公众号文章重命名处理异常')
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
        secrets,
        tokens,
        openLink,
        resolveRoot: (): string => resolveStorageRoot().fsPath,
    })
    const publish = new WechatPublishService({
        db: wechatDb,
        secrets,
        tokens,
        materials,
        issues,
        snapshot,
    })
    // 四个运营服务只依赖账号表、密钥与 Token 缓存，共用同一组依赖
    const tokenDeps = { db: wechatDb, secrets, tokens }
    // 素材库图文：列表与摘要复用批次服务，群发复用发布服务，本层只补打开与二维码
    const materialNews = new WechatMaterialNewsService({
        db: wechatDb,
        secrets,
        tokens,
        issues,
        publish,
        openLink,
    })
    // 两个面板共用同一份公众号路由：仪表盘发起账号与批次动作，工作流面板发起运营分区请求
    const routes = new WechatRoutes({
        accounts,
        qrcode: new WechatQrcodeService(tokenDeps),
        issues,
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
    }
}

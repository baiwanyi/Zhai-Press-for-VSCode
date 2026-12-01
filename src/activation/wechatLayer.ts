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
import { configureWechatProxy } from '@modules/wechat/client'
import { WechatCommentService } from '@modules/wechat/commentService'
import { createWechatSecretStore } from '@modules/wechat/credentials'
import { openWechatDatabase } from '@modules/wechat/db/connection'
import { WechatFanService } from '@modules/wechat/fanService'
import { WechatFanSyncService } from '@modules/wechat/fanSyncService'
import { WechatFanWriteService } from '@modules/wechat/fanWriteService'
import { WechatMaterialNewsService } from '@modules/wechat/materialNewsService'
import { WechatMaterialService } from '@modules/wechat/materialService'
import { WechatMenuService } from '@modules/wechat/menuService'
import { WechatNewsRenameService } from '@modules/wechat/newsRenameService'
import { WechatNewsService } from '@modules/wechat/newsService'
import { createWechatProxyAccess } from '@modules/wechat/proxyAccess'
import { createWechatAccountSyncTransport } from '@modules/wechat/proxyAccountSync'
import { registerWechatBindingCommands } from '@modules/wechat/proxyBindingCommand'
import type { OperationIdStore } from '@modules/wechat/proxyIdempotency'
import { ProxyInvoker } from '@modules/wechat/proxyInvoke'
import { ProxySession } from '@modules/wechat/proxySession'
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
    /** 索引库：图文服务据此校验导入源路径确属已索引文件 */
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

/** 当前生效的中转会话：供绑定 / 吊销命令复用，未配置平台地址时为 null */
let activeProxySession: ProxySession | null = null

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
 * 装配中转传输：读取 `zhai.cloudbase.envId` 推导中转地址后注入 client。
 * 复用约定：地址公式固定为 `https://<环境ID>.service.tcloudbase.com/wechat`，与云函数网关路径一致。
 * 关键约束：环境 ID 为空时不注入，让 client 给出「尚未配置云开发环境」的明确提示。
 */
function applyProxyTransport(context: vscode.ExtensionContext): void {
    // 先清空再判定：环境 ID 被删空时必须让上一份会话失效，否则设置清空后仍会沿用旧基址
    activeProxySession = null
    const envId = vscode.workspace.getConfiguration('zhai.cloudbase').get<string>('envId', '').trim()
    if (envId.length === 0) {
        return
    }
    const baseUrl = `https://${envId}.service.tcloudbase.com/wechat`
    const session = new ProxySession({
        baseUrl,
        readSecret: (key: string): Promise<string | undefined> => Promise.resolve(context.secrets.get(key)),
        writeSecret: (key: string, value: string): Promise<void> =>
            Promise.resolve(context.secrets.store(key, value)),
        deleteSecret: (key: string): Promise<void> => Promise.resolve(context.secrets.delete(key)),
        readState: (key: string): string | undefined => context.globalState.get<string>(key),
        writeState: (key: string, value: string): Promise<void> =>
            Promise.resolve(context.globalState.update(key, value)),
    })
    const invoker = new ProxyInvoker({ session, operationIdStore: createOperationIdStore(context.globalState) })
    configureWechatProxy({ invoke: (request) => invoker.invoke(request) })
    activeProxySession = session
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
    // 中转平台装配：公众号请求全部经它转发，客户端不再持有 AppSecret、不再换取 access_token
    applyProxyTransport(context)
    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration('zhai.cloudbase.envId')) {
                applyProxyTransport(context)
            }
        }),
    )
    const accounts = new WechatAccountService({
        db: wechatDb,
        secrets,
        tokens,
        state: context.globalState,
        // 账号保存后自动同步至中转平台：平台基址未配置时由传输层给出可重试的中文提示
        syncTransport: createWechatAccountSyncTransport(() => activeProxySession),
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
    // 设备绑定与吊销：配对码换凭据、查看本组设备、单设备吊销；绑定成功后补同步账号
    registerWechatBindingCommands(context, () => activeProxySession, syncAccountsAfterPairing)
    // 图文服务复用索引库做导入源校验：路径先回查 files 表，再读盘，前端无法指定任意文件
    const news = new WechatNewsService({ db: wechatDb, indexDb })
    // 图文文章与笔记同构：保存时让 md 文件名跟随正文一级标题，同步 wechat.db 的 title 与 file_path；
    // 宿主经 workspace.fs 的写入不产生保存事件，两条通道不会互相触发
    const newsRename = new WechatNewsRenameService(wechatDb)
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
        news,
        snapshot,
    })
    // 四个运营服务只依赖账号表、密钥与 Token 缓存，共用同一组依赖
    const tokenDeps = { db: wechatDb, secrets, tokens }
    // 素材库图文：列表与摘要复用图文服务，群发复用发布服务，本层只补打开与二维码
    const materialNews = new WechatMaterialNewsService({
        db: wechatDb,
        secrets,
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
        // 平台接入：设备列表、配对、吊销与登出走同一份会话，未配置平台基址时给出中文提示
        proxy: createWechatProxyAccess(() => activeProxySession),
        openLink,
    })
    return {
        routes,
        onAuthFailure: (listener: WechatAuthFailureListener): vscode.Disposable => authFailure.event(listener),
    }
}

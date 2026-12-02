/**
 * 仪表盘页内路由：Webview 没有地址栏，以 hash 承载唯一可寻址的页面路径，前进后退与手动导航同源。
 * 供 dashboardScreen 与各入口共用，纯函数便于单测；新增页面只需扩充解析分支，不引入前端路由库。
 * 关键约束：未登记路径与非法编码一律回落首页，避免面板重载后停在空白页；
 * 作品详情路径的作品名以 encodeURIComponent 承载，解码后仍须是单段且不含上跳片段；
 * 公众号只有模块级图文列表一条路由，不按账号 id 分路径。
 */

/** 作品模块的一级目录名：详情路由据此拼装与还原 dirPath */
export const PRESS_MODULE_PATH = 'press'

/** 笔记模块的一级目录名：与 shared/types/workflow 的 NOTES_MODULE_KEY 同值 */
const NOTES_MODULE_PATH = 'notes'

/** 公众号模块的一级目录名：与宿主 wechat.db 及工作流模块键保持一致 */
const WECHAT_MODULE_PATH = 'wechat'

/** 内容归属：null 表示打开了文档但不属于任何已接入模块 */
export type DashboardContentScope = 'press' | 'note' | 'wechat' | null

/**
 * 判定当前文档的内容归属：undefined 表示无从判定（焦点不在文本编辑器），此时保持当前页；
 * null 表示有编辑器但文档不属于任何已接入模块，仪表盘应回概览首页。
 * 关键约束：作品以宿主下发的 projectDir 为准，其余按相对路径的一级目录名判定；
 * 有编辑器却拿不到索引内路径（未保存的 untitled、索引外文件）即视为无归属——
 * 若沿用上一次归属，面板会停在上一篇文档的页面上，切文档等于没切；
 * 焦点不在编辑器（打开设置、切到其它视图）一律不做判定，避免面板被无谓弹回首页；
 * 与 workflow/layout/contentScope 的 readContentScope 同名不同义：这里作品优先（press 通道实时计算、不会残留），
 * 工作流侧笔记/公众号优先（其 projectDir 可能滞后），两处不可互相替换。
 */
export function readDashboardScope(
    activePath: string | null,
    projectDir: string | null,
    hasEditor: boolean,
): DashboardContentScope | undefined {
    if (projectDir !== null) {
        return 'press'
    }
    if (!hasEditor) {
        return undefined
    }
    if (activePath === null) {
        return null
    }
    const moduleKey = activePath.split('/')[0]
    if (moduleKey === PRESS_MODULE_PATH) {
        return 'press'
    }
    if (moduleKey === NOTES_MODULE_PATH) {
        return 'note'
    }
    if (moduleKey === WECHAT_MODULE_PATH) {
        return 'wechat'
    }
    return null
}

/**
 * 归属回落判定：非作品、非公众号归属且相对上次发生了切换时，仪表盘应回概览首页。
 * 关键约束：undefined 表示焦点不在文本编辑器、无从判定，一律保持当前页；
 * press 与 wechat 归属交给各自的跟随逻辑处理，本函数不参与，避免两条规则抢同一个导航；
 * 归属未变化时不重复导航，用户手动进出其它页不会被弹回；
 * 已在首页时不再产出导航，省掉一次无意义的 hash 写入。
 */
export function shouldFallbackToHome(
    scope: DashboardContentScope | undefined,
    previousScope: DashboardContentScope | undefined,
    routeName: DashboardRoute['name'],
): boolean {
    if (scope === undefined || scope === 'press' || scope === 'wechat' || scope === previousScope) {
        return false
    }
    return routeName !== 'home'
}

/**
 * 页内路由：概览首页、回收站、作品列表、作品详情（携带相对存储根的 dirPath）、
 * 公众号图文列表（本地草稿池与指定账号两条路由）。
 */
export type DashboardRoute =
    | { name: 'home' }
    | { name: 'trash' }
    | { name: 'press' }
    | { name: 'pressProject'; dirPath: string }
    | { name: 'wechat' }

/** 作品详情路径的匹配式：只接受单段作品名，多余层级一律视为未登记 */
const PROJECT_PATH_PATTERN = /^\/press\/([^/]+)$/

/** 概览首页路由：解析兜底与导航共用 */
export function createHomeRoute(): DashboardRoute {
    return { name: 'home' }
}

/** 回收站页路由 */
export function createTrashRoute(): DashboardRoute {
    return { name: 'trash' }
}

/** 作品列表页路由 */
export function createPressRoute(): DashboardRoute {
    return { name: 'press' }
}

/** 作品详情页路由 */
export function createPressProjectRoute(dirPath: string): DashboardRoute {
    return { name: 'pressProject', dirPath }
}

/** 公众号图文列表入口路由 */
export function createWechatRoute(): DashboardRoute {
    return { name: 'wechat' }
}

/** 上一级路由：详情页回各自列表页，列表页与概览首页回首页（首页没有更上一层） */
export function createParentRoute(route: DashboardRoute): DashboardRoute {
    switch (route.name) {
        case 'pressProject':
            return createPressRoute()
        default:
            return createHomeRoute()
    }
}

/**
 * 解码作品名：非法编码或越界片段返回 null，由调用方回落首页。
 * 安全约束：解码可能产出 `/`、`\`、`.`、`..`，这些片段会把路径带出作品目录，一律拒绝。
 */
function decodeProjectName(encoded: string): string | null {
    let name: string
    try {
        name = decodeURIComponent(encoded)
    } catch {
        return null
    }
    const isUnsafe = name.length === 0 || name === '.' || name === '..' || name.includes('/') || name.includes('\\')
    return isUnsafe ? null : name
}

/** 解析地址栏 hash：#/press → 作品列表，#/wechat → 公众号图文列表，其余回落首页 */
export function parseRoute(hash: string): DashboardRoute {
    const path = hash.startsWith('#') ? hash.slice(1) : hash
    if (path === '/') {
        return createHomeRoute()
    }
    if (path === '/trash') {
        return createTrashRoute()
    }
    if (path === '/press') {
        return createPressRoute()
    }
    if (path === '/wechat') {
        return createWechatRoute()
    }
    const matchedProject = PROJECT_PATH_PATTERN.exec(path)
    if (matchedProject?.[1] !== undefined) {
        const name = decodeProjectName(matchedProject[1])
        if (name !== null) {
            return createPressProjectRoute(`${PRESS_MODULE_PATH}/${name}`)
        }
        return createHomeRoute()
    }
    return createHomeRoute()
}

/** 生成页面路径对应的 hash，供导航写入地址栏 */
export function toHash(route: DashboardRoute): string {
    switch (route.name) {
        case 'trash':
            return '#/trash'
        case 'press':
            return '#/press'
        case 'pressProject':
            return `#/press/${encodeURIComponent(route.dirPath.replace(/^press\//, ''))}`
        case 'wechat':
            return '#/wechat'
        default:
            return '#/'
    }
}

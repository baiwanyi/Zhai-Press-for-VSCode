/**
 * 内容归属：把宿主下发的当前文档事实归到「作品 / 笔记 / 公众号」三类之一，决定专属分区组与对话作用域。
 * 复用约定：笔记模块键取 shared/types/workflow 的 NOTES_MODULE_KEY，作品目录以 projectDir 为准
 * （宿主只从 press/{作品名}/... 推导），公众号账号目录取 shared/types/wechat 的 readWechatAccountDir，
 * 前端不自行拼接路径；归属为 null 表示文档不属于任何已接入模块。
 * 关键约束：归属、专属分区、作用域目录都由本文件推导，导航、内容区与对话页不得各自判断，避免口径漂移；
 * 作品归属以 projectDir 存在为准——press 一级目录下的散文档不算作品文档，只显示常驻分区；
 * 对话粒度与归属一一对应：微博整个模块一份、笔记每篇文档一份、作品整个作品一份、公众号每个账号一份；
 * 公众号既可能来自「打开了 wechat/ 目录下的文档」，也可能来自「用户在仪表盘选了公众号」，
 * 后者用 selectedModule 判定：选模块是显式意图，不依赖当前打开哪个文件；
 * 微博没有文档目录：宿主在微博面板获得焦点时直接下发 module=weibo，切回编辑器即恢复文档归属；
 * 该意图只对「选定当时的那份文档」有效——宿主在活跃文档变化时清空它（见 WorkflowRouter），
 * 因此菜单始终跟随当前文档，不会被残留的模块选定压住。
 */
import { NOTES_MODULE_KEY, WECHAT_MODULE_KEY, WEIBO_MODULE_KEY } from '@shared/types/workflow'
import type { WorkflowContextState } from '@shared/types/workflow'
import type { WorkflowSection } from './workflowSections'

/** 公众号与微博模块键：定义在 shared，这里转出以保持既有引用不变 */
export { WECHAT_MODULE_KEY, WEIBO_MODULE_KEY }

/** 内容归属：null 表示文档不属于任何已接入模块 */
export type ContentScope = 'press' | 'note' | 'wechat' | 'weibo'

/** 归属 → 专属分区：公众号的账号管理与五项运营菜单、写作管理的四项并列；微博只有常驻分区 */
export const SCOPE_SECTIONS: Readonly<Record<ContentScope, readonly WorkflowSection[]>> = {
    press: ['setting', 'character', 'outline', 'naming'],
    note: [],
    wechat: ['account', 'menu', 'material', 'stats', 'comment', 'fans'],
    weibo: [],
}

/** 常驻分区：与内容归属无关，任何文档下都可用；上传与媒体、在线图库并列，都是素材入口 */
export const RESIDENT_SECTIONS: readonly WorkflowSection[] = [
    'chat',
    'media',
    'upload',
    'stock',
    'proofread',
    'annotation',
    'snapshot',
    'usage',
]

/**
 * 读取当前文档的内容归属：笔记与公众号看一级目录名，作品看 projectDir，其余为 null。
 * 关键约束：笔记/公众号判定排在作品之前——当前文档事实（module）优先于作品选定，
 * 否则在作品内打开笔记时会因 projectDir 尚未清空而判成作品归属，专属分区与对话作用域都切不过去；
 * 公众号在「选了模块但没打开该模块文档」时也要成立，故 module 之后再看 selectedModule。
 */
export function readContentScope(context: WorkflowContextState): ContentScope | null {
    // 微博没有文档目录，宿主以「当前活跃标签是微博面板」直接给出 module=weibo，
    // 该事实已包含「标签是否在前台」，故排在最前；切回任何编辑器标签时宿主会改回文档归属
    if (context.module === WEIBO_MODULE_KEY) {
        return 'weibo'
    }
    if (context.module === NOTES_MODULE_KEY) {
        return 'note'
    }
    if (context.module === WECHAT_MODULE_KEY || context.selectedModule === WECHAT_MODULE_KEY) {
        return 'wechat'
    }
    if (context.projectDir !== null) {
        return 'press'
    }
    return null
}

/**
 * 当前内容的对话作用域键：微博整个模块一份、笔记每篇文档一份、作品整个作品一份、公众号每个账号一份。
 * 关键约束：
 * - 作品按作品目录聚合——作品内换章不切会话，否则同一场对话会被拆散到每章、上下文无法延续；
 * - 公众号按账号目录聚合（wechat/{appid}），同一账号下所有批次与文章共用一份对话；
 *   不在账号目录下的公众号文档与运营面板一起回落到模块键，不落到 root；
 * - 笔记按文档路径隔离，同一目录下的不同笔记各用一份对话，没有活跃文档时回落模块目录；
 * - 微博没有文档目录，作用域固定为模块键，不绑到背后保留的文档。
 */
export function readScopeDir(context: WorkflowContextState, scope: ContentScope | null): string | null {
    if (scope === null) {
        return null
    }
    if (scope === 'press') {
        return context.projectDir
    }
    if (scope === 'wechat') {
        // 图文目录不承载账号信息：公众号对话固定模块级，不随账号切换
        return WECHAT_MODULE_KEY
    }
    if (scope === 'weibo') {
        return WEIBO_MODULE_KEY
    }
    return context.docPath ?? NOTES_MODULE_KEY
}

/** 当前归属下可用的分区：常驻分区 + 该归属的专属分区 */
export function readAvailableSections(scope: ContentScope | null): readonly WorkflowSection[] {
    if (scope === null) {
        return RESIDENT_SECTIONS
    }
    return [...RESIDENT_SECTIONS, ...SCOPE_SECTIONS[scope]]
}

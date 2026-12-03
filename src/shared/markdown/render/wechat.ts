/**
 * 公众号渲染公共入口：保留原有导入路径，实际实现按依赖加载、图片节点与渲染编排拆分。
 */
export type { WechatRenderOptions, WechatRenderResult } from './wechat.render'
export { renderWechatHtml } from './wechat.render'

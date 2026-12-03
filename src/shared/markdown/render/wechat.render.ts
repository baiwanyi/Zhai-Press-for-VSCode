/**
 * 公众号 HTML 渲染：Markdown → 可直接提交到草稿箱的正文 HTML。
 * 复用约定：解析走 unified + remark-parse + remark-gfm + remark-rehype，样式内联走 juice；
 * 渲染依赖与图片节点处理分别交给 wechat.deps / wechat.images。
 * 关键约束：公众号不支持 <style> 与外链 CSS，输出必须是内联样式，juice 处理后不得残留 style 标签；
 * 图片只收集地址、不上传——上传素材与改写 URL 属于推送链路，渲染保持纯函数、可重复执行；
 * 输出为正文片段（外层一个 section），不含 html/body，微信编辑器按片段接收；
 * 不开放内联 HTML 解析（不挂 rehype-raw），避免把不可信标签带进平台过滤器。
 */
import { ensureRenderDeps } from './wechat.deps'
import { collectImageNodes, collectImageUrlsFromTree } from './wechat.images'
import { DEFAULT_WECHAT_THEME_CSS } from './wechatTheme'

/** 渲染结果 */
export interface WechatRenderResult {
    /** 内联样式后的正文片段 */
    html: string
    /** 正文引用的图片地址（按出现顺序去重），供推送前上传素材 */
    imageUrls: string[]
}

/** 渲染选项 */
export interface WechatRenderOptions {
    /** 自定义主题 CSS：整段替换默认主题，不做合并，避免两套规则互相覆盖 */
    themeCss?: string
    /**
     * 图片地址改写：返回 null 表示保持原样。
     * 关键约束：改写发生在 mdast 上、渲染之前，调用方在这里完成「本地上传素材 / 外链保留」的决策。
     */
    resolveImageUrl?: (url: string) => Promise<string | null>
}

/**
 * 渲染公众号正文：Markdown → 内联样式 HTML。
 * 关键约束：juice 的 inlineContent 只处理传入的片段与 CSS，不读外部样式表；
 * 关闭 applyStyleTags 是因为输入里不应存在 style 标签，开启反而会把不可信的标签样式带进来；
 * 图片地址改写发生在 mdast 上（resolveImageUrl），渲染后不再动 HTML 字符串——
 * 属性值在序列化时会被转义，字符串比对会漏掉这类差异。
 */
export async function renderWechatHtml(
    markdown: string,
    options: WechatRenderOptions = {},
): Promise<WechatRenderResult> {
    const deps = await ensureRenderDeps()
    const mdast = deps.unified().use(deps.remarkParse).use(deps.remarkGfm).parse(markdown)
    const imageUrls = collectImageUrlsFromTree(deps, mdast)
    if (options.resolveImageUrl !== undefined) {
        const resolve = options.resolveImageUrl
        const nodes = collectImageNodes(deps, mdast)
        // 并发上传、按节点顺序回写：避免一张慢图阻塞后续请求，结果仍与原文顺序一致
        const resolved = await Promise.all(nodes.map((node) => resolve(node.url)))
        nodes.forEach((node, index) => {
            const next = resolved[index]
            if (next !== null && next !== undefined && next.length > 0) {
                node.url = next
            }
        })
    }
    const hast = await deps.unified().use(deps.remarkRehype).run(mdast)
    const rawHtml = deps.unified().use(deps.rehypeStringify).stringify(hast)
    const fragment = `<section>${rawHtml}</section>`
    const html = deps.juice.inlineContent(fragment, options.themeCss ?? DEFAULT_WECHAT_THEME_CSS, {
        applyStyleTags: false,
        removeStyleTags: true,
        preserveMediaQueries: false,
        inlinePseudoElements: false,
    })
    return { html, imageUrls }
}

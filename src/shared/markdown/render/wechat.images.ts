/**
 * 公众号图片节点处理：只认 Markdown 图片语法，改写发生在 mdast 上。
 * 复用约定：依赖渲染依赖模块提供的 unified 与 visit，不引入新的解析链。
 * 关键约束：imageUrls 必须在改写前按原地址收集并去重；改写只接受非 null 且非空的字符串。
 */
import type { RenderDeps } from './wechat.deps'
import type { Image, Root as MdastRoot } from 'mdast'

/** 收集正文中的图片地址：只认 Markdown 图片语法，内联 HTML 不参与 */
export function collectImageUrls(deps: RenderDeps, markdown: string): string[] {
    const tree = deps.unified().use(deps.remarkParse).use(deps.remarkGfm).parse(markdown)
    return collectImageUrlsFromTree(deps, tree)
}

/** 从已解析的 mdast 收集图片地址：渲染链已持有语法树时避免二次 parse */
export function collectImageUrlsFromTree(deps: RenderDeps, tree: MdastRoot): string[] {
    const urls: string[] = []
    const seen = new Set<string>()
    for (const node of collectImageNodes(deps, tree)) {
        if (node.url.length > 0 && !seen.has(node.url)) {
            seen.add(node.url)
            urls.push(node.url)
        }
    }
    return urls
}

/** 收集 mdast 中的图片节点：改写 url 需要在语法树上做，字符串替换会漏掉属性转义差异 */
export function collectImageNodes(deps: RenderDeps, tree: MdastRoot): Image[] {
    const nodes: Image[] = []
    deps.visit(tree, 'image', (node: Image) => {
        nodes.push(node)
    })
    return nodes
}

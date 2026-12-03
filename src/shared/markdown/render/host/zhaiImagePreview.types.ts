/**
 * markdown-it 预览插件的最小结构类型：避免引入 @types/markdown-it 或改变运行时依赖。
 */
/** 渲染选项：只透传给原规则，不做解释 */
export type RendererOptions = Record<string, unknown>

/** token 的最小接口：只需要读写属性 */
export interface MarkdownToken {
    attrGet(name: string): string | null
    attrSet(name: string, value: string): void
}

/** markdown-it 传入的渲染环境：预览扩展会放置当前文档 Uri */
export interface MarkdownEnv {
    currentDocument?: { fsPath: string }
}

/** markdown-it 渲染器的最小接口：保留原有 image 规则以便链式调用 */
export interface MarkdownRenderer {
    rules: Record<string, RenderRule | undefined>
    renderToken(tokens: readonly MarkdownToken[], idx: number, options: RendererOptions): string
}

/** 渲染规则签名，与 markdown-it 的 Renderer.RenderRule 对齐 */
export type RenderRule = (
    tokens: readonly MarkdownToken[],
    idx: number,
    options: RendererOptions,
    env: MarkdownEnv,
    self: MarkdownRenderer,
) => string

/** markdown-it 实例的最小接口 */
export interface MarkdownItLike {
    renderer: MarkdownRenderer
}

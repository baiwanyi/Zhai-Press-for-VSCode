/**
 * markdown-it 预览图片插件：只包装 image 规则，命中 @zhai/ 前缀时改写 src。
 * 复用约定：地址解析交给 zhaiImagePreview.src，结构类型取 zhaiImagePreview.types。
 * 关键约束：命中后仍调用原 fallback 或 self.renderToken，不接管整篇渲染。
 */
import { resolvePreviewSrc } from './zhaiImagePreview.src'
import type { MarkdownItLike } from './zhaiImagePreview.types'

/** 挂载插件：只包装 image 渲染规则，命中前缀时改写 src 后交给原规则 */
export function zhaiImagePathPlugin(md: MarkdownItLike): void {
    const fallback = md.renderer.rules.image
    md.renderer.rules.image = (tokens, idx, options, env, self): string => {
        const token = tokens[idx]
        if (token !== undefined) {
            const src = token.attrGet('src')
            if (src !== null) {
                const replaced = resolvePreviewSrc(src, env.currentDocument?.fsPath)
                if (replaced !== null) {
                    token.attrSet('src', replaced)
                }
            }
        }
        if (fallback === undefined) {
            return self.renderToken(tokens, idx, options)
        }
        return fallback(tokens, idx, options, env, self)
    }
}

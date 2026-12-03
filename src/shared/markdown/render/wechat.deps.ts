/**
 * 公众号渲染依赖：七个重包的首次动态加载与失败重试。
 * 复用约定：并发加载的 Promise 在模块级共享，失败后清空句柄，下次渲染可重试。
 * 关键约束：保持动态 import，避免把 unified/juice 生态带入激活期或 Webview 构建图。
 */
import type juice from 'juice'
import type rehypeStringify from 'rehype-stringify'
import type remarkGfm from 'remark-gfm'
import type remarkParse from 'remark-parse'
import type remarkRehype from 'remark-rehype'
import type { unified } from 'unified'
import type { visit } from 'unist-util-visit'

/** 延迟加载的渲染依赖：类型直接取各包导出的类型，避免另写一份手写签名 */
export interface RenderDeps {
    juice: typeof juice
    unified: typeof unified
    remarkParse: typeof remarkParse
    remarkGfm: typeof remarkGfm
    remarkRehype: typeof remarkRehype
    rehypeStringify: typeof rehypeStringify
    visit: typeof visit
}

let renderDeps: Promise<RenderDeps> | null = null

/** 加载渲染依赖：七个包并发加载，任一失败即整体失败（不吞错，交由调用方决定如何提示） */
async function loadRenderDeps(): Promise<RenderDeps> {
    const [
        juiceModule,
        unifiedModule,
        remarkParseModule,
        remarkGfmModule,
        remarkRehypeModule,
        rehypeStringifyModule,
        visitModule,
    ] = await Promise.all([
        import('juice'),
        import('unified'),
        import('remark-parse'),
        import('remark-gfm'),
        import('remark-rehype'),
        import('rehype-stringify'),
        import('unist-util-visit'),
    ])
    return {
        juice: juiceModule.default,
        unified: unifiedModule.unified,
        remarkParse: remarkParseModule.default,
        remarkGfm: remarkGfmModule.default,
        remarkRehype: remarkRehypeModule.default,
        rehypeStringify: rehypeStringifyModule.default,
        visit: visitModule.visit,
    }
}

/** 惰性加载渲染依赖：并发首调用共享同一份 Promise，失败时清空句柄，下次渲染可重试 */
export function ensureRenderDeps(): Promise<RenderDeps> {
    if (renderDeps === null) {
        renderDeps = loadRenderDeps().catch((error: unknown) => {
            renderDeps = null
            throw error
        })
    }
    return renderDeps
}

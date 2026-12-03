/**
 * @zhai/ 预览地址解析：优先内联 data URI，其次相对当前文档，跨盘退回 file://。
 * 复用约定：路径判定走 @shared/utils/zhaiPath，内联缓存走独立缓存模块。
 * 关键约束：非存储根引用返回 null；存储根在调用时读取，不缓存 root。
 */
import * as path from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolveStorageRoot } from '@modules/common/config'
import { readZhaiRelativePath } from '@shared/utils/zhaiPath'
import { toInlineDataUri } from './zhaiImagePreview.inlineCache'

/**
 * 把 @zhai/ 引用转成预览可加载的地址：优先内联 data URI，其次相对当前文档，跨盘退回 file://。
 * 非存储根引用返回 null，调用方据此保持原值。
 */
export function resolvePreviewSrc(src: string, documentPath: string | undefined): string | null {
    const relative = readZhaiRelativePath(src)
    if (relative === null) {
        return null
    }
    const absolute = path.join(resolveStorageRoot().fsPath, ...relative.split('/'))
    const inlined = toInlineDataUri(absolute, path.extname(absolute).slice(1).toLowerCase())
    if (inlined !== null) {
        return inlined
    }
    if (documentPath !== undefined && documentPath !== '') {
        const related = path.relative(path.dirname(documentPath), absolute)
        if (related !== '' && !path.isAbsolute(related)) {
            return related.split(path.sep).join('/')
        }
    }
    return pathToFileURL(absolute).toString()
}

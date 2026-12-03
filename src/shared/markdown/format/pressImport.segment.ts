/**
 * 作品导入文件名片段：清洗卷名与章节名，保证跨平台可落盘。
 * 复用约定：控制字符与空白归一取自 pressImport.text。
 * 关键约束：Windows 保留名加下划线前缀；非法字符替换后仍按上限截断。
 */
import { INLINE_SPACE_PATTERN, stripControlChars } from './pressImport.text'

/** 章节标题与卷名的长度上限：兼顾文件名可读性与 Windows 路径长度 */
const MAX_SEGMENT_LENGTH = 40

/** 文件名与目录名中不可出现的字符 */
const ILLEGAL_SEGMENT_CHARS = /[\\/:*?"<>|]/gu

/** 两位序号前缀：与作品命名规则保持一致 */
export function toOrderPrefix(order: number): string {
    return String(order).padStart(2, '0')
}

/** 清洗为可用的文件名片段：去控制字符与非法字符、去首尾空白与结尾点，过长截断 */
export function sanitizeSegment(raw: string, maxLength = MAX_SEGMENT_LENGTH): string {
    const cleaned = stripControlChars(raw)
        .replace(ILLEGAL_SEGMENT_CHARS, ' ')
        .replace(INLINE_SPACE_PATTERN, ' ')
        .trim()
        .replace(/\.+$/u, '')
        .trim()
    if (cleaned.length === 0) {
        return ''
    }
    const guarded = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])$/iu.test(cleaned) ? `_${cleaned}` : cleaned
    return guarded.length > maxLength ? guarded.slice(0, maxLength).trim() : guarded
}

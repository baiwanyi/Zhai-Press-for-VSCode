/**
 * 作品导入公共入口：保留原有导入路径，实现按文本、标题、片段、正文与编排拆分。
 */
export type { ParsedChapter, ParsedNovel } from './pressImport.parse'
export { parseNovel } from './pressImport.parse'
export { sanitizeSegment } from './pressImport.segment'

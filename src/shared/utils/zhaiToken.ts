/**
 * @zhai 正文令牌：识别用户手写的资源引用，拆出行号并支持按位置切分与重建文本。
 * 复用约定：令牌不参与资源解析，只用于识别与定位；替换与剥离共用同一份下标推进规则。
 * 关键约束：空段、`.`、`..` 与含冒号的段一律拒绝，避免拼出跳出存储根的路径；
 * 行号限定安全整数，倒序范围同样拒绝。
 */

/** 正文令牌：`@zhai` + 一个分隔符起头，遇到空白、引号、尖括号与常见中英文标点即止 */
export const ZHAI_TOKEN_PATTERN = /@zhai[\\/][^\s<>"'`，。；、！？（）【】「」『』]+/gu

/** 令牌解析结果：存储根相对路径与行范围（单行时首尾相同） */
export interface ZhaiTarget {
    relative: string
    startLine: number | null
    endLine: number | null
}

/** 解析单个令牌：拆出行号并逐段校验 */
export function parseZhaiTarget(token: string): ZhaiTarget | null {
    if (!/^@zhai[\\/]/u.test(token)) {
        return null
    }
    const matched = /^(.*?)(?::(\d+)(?:-(\d+))?)?$/u.exec(token.slice('@zhai'.length + 1))
    if (matched === null) {
        return null
    }
    const segments = (matched[1] ?? '').split(/[\\/]+/u)
    for (const segment of segments) {
        if (segment === '' || segment === '.' || segment === '..' || segment.includes(':')) {
            return null
        }
    }
    const start = matched[2] === undefined ? null : Number(matched[2])
    const end = start === null ? null : matched[3] === undefined ? start : Number(matched[3])
    if (
        start !== null &&
        (!Number.isSafeInteger(start) || start < 1 || (end !== null && (!Number.isSafeInteger(end) || end < start)))
    ) {
        return null
    }
    return { relative: segments.join('/'), startLine: start, endLine: end }
}

/** 令牌命中：保留原始位置，便于调用方按需替换或剥离 */
export interface ZhaiTokenMatch {
    token: string
    index: number
    target: ZhaiTarget
}

/** 扫描文本里的全部合法令牌：解析失败的整条跳过，其余按出现顺序返回 */
export function readZhaiTargets(text: string): ZhaiTokenMatch[] {
    const matches: ZhaiTokenMatch[] = []
    for (const match of text.matchAll(ZHAI_TOKEN_PATTERN)) {
        const target = parseZhaiTarget(match[0])
        if (target !== null) {
            matches.push({ token: match[0], index: match.index, target })
        }
    }
    return matches
}

/**
 * 按令牌位置把文本切成片段：片段数恒为「命中数 + 1」，第 i 个片段的末尾紧跟第 i 个令牌。
 */
export function splitZhaiSegments(text: string, matches: readonly ZhaiTokenMatch[]): string[] {
    const segments: string[] = []
    let cursor = 0
    for (const match of matches) {
        segments.push(text.slice(cursor, match.index))
        cursor = match.index + match.token.length
    }
    segments.push(text.slice(cursor))
    return segments
}

/**
 * 按令牌位置重建文本：replacements[i] 替换第 i 个命中，传原 token 即保留。
 * replacements 少于命中数时按「保留原令牌」补齐，调用方漏算一项不会吞掉正文。
 */
export function spliceZhaiSegments(
    text: string,
    matches: readonly ZhaiTokenMatch[],
    replacements: readonly string[],
): string {
    const segments = splitZhaiSegments(text, matches)
    let output = segments[0] ?? ''
    matches.forEach((match, index) => {
        output += replacements[index] ?? match.token
        output += segments[index + 1] ?? ''
    })
    return output
}

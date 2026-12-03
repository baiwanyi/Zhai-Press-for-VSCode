/**
 * 作品文档字段值归一化：数组、数字、标签与数值区间。
 */

function toList(value: string | undefined): string[] {
    if (value === undefined) {
        return []
    }
    return value
        .replace(/^\[|\]$/g, '')
        .split(/[、,，;；/]/u)
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
}

/** 读取首个数字：用于字数、序号、张力等数值字段，未命中返回 null */
function toNumber(value: string | undefined): number | null {
    if (value === undefined) {
        return null
    }
    const matched = /(\d+)/.exec(value.replace(/,/g, ''))
    if (matched?.[1] === undefined) {
        return null
    }
    const parsed = Number.parseInt(matched[1], 10)
    return Number.isNaN(parsed) ? null : parsed
}

function readLabel(value: string | undefined, fallback: string): string {
    if (value === undefined) {
        return fallback
    }
    const label = value.split(/[（(]/u)[0]?.trim() ?? ''
    return label.length > 0 ? label : fallback
}

function readRange(value: string | undefined): [number | null, number | null] {
    if (value === undefined) {
        return [null, null]
    }
    const parts = value.split('/')
    return [toNumber(parts[0]), parts.length > 1 ? toNumber(parts[1]) : null]
}

export { toList, toNumber, readLabel, readRange }

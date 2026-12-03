/**
 * 作品导入文本归一化：控制字符过滤、全角数字与标题空白处理、中文数字解析。
 * 复用约定：只做纯文本转换，不依赖章节或卷的业务语义。
 * 关键约束：中文数字只支持到千位，读不懂返回 null 交由调用方决定回落。
 */

/** 中文与阿拉伯数字字符集：卷号、章号与序号校验共用同一字符类 */
export const NUMBER_CHARS = '0-9０-９零〇一二三四五六七八九十百千两壹贰叁肆伍陆柒捌玖拾佰仟'

/** 标题行归一化时折叠的空白：含全角空格与制表符 */
export const INLINE_SPACE_PATTERN = /\s+/gu

/** 全角数字码点偏移：归一化时统一转半角，让「第１２章」与「第12章」走同一套匹配 */
const FULLWIDTH_DIGIT_OFFSET = 0xfee0

/** 中文数字符号到数值的映射：覆盖大小写与「两」等异体写法 */
const CHINESE_DIGITS: Readonly<Record<string, number>> = {
    零: 0,
    〇: 0,
    一: 1,
    壹: 1,
    二: 2,
    两: 2,
    贰: 2,
    三: 3,
    叁: 3,
    四: 4,
    肆: 4,
    五: 5,
    伍: 5,
    六: 6,
    陆: 6,
    七: 7,
    柒: 7,
    八: 8,
    捌: 8,
    九: 9,
    玖: 9,
}

/** 中文数字位权：只支持到千位，足以覆盖长篇连载的卷号与章号 */
const CHINESE_UNITS: Readonly<Record<string, number>> = {
    十: 10,
    拾: 10,
    百: 100,
    佰: 100,
    千: 1000,
    仟: 1000,
}

/**
 * 剔除控制字符：会污染文件系统与展示。
 * 统一按 Unicode Cc 类别判断，覆盖 DEL 与 C1 控制字符。
 */
export function stripControlChars(value: string): string {
    return [...value].filter((char) => !/\p{Cc}/u.test(char)).join('')
}

/** 全角数字转半角：编码探测后仍可能残留全角标号，统一后再匹配 */
function toHalfWidthDigits(value: string): string {
    return value.replace(/[０-９]/gu, (char) => {
        const code = char.codePointAt(0) ?? 0
        return String.fromCodePoint(code - FULLWIDTH_DIGIT_OFFSET)
    })
}

/** 标题行归一：全角数字转半角、连续空白（含全角空格）压成单个空格并去首尾 */
export function normalizeHeadingLine(line: string): string {
    return toHalfWidthDigits(stripControlChars(line)).replace(INLINE_SPACE_PATTERN, ' ').trim()
}

/** 读取标号数值：阿拉伯数字直接转，中文数字按位权累加，无法解析返回 null */
export function readNumberValue(raw: string): number | null {
    if (/^\d+$/u.test(raw)) {
        return Number.parseInt(raw, 10)
    }
    let section = 0
    let digit: number | null = null
    for (const char of raw) {
        const value = CHINESE_DIGITS[char]
        if (value !== undefined) {
            digit = value
            continue
        }
        const unit = CHINESE_UNITS[char]
        if (unit === undefined) {
            return null
        }
        section += (digit ?? 1) * unit
        digit = null
    }
    return section + (digit ?? 0)
}

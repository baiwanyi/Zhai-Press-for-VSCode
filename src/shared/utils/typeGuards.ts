/**
 * 基础类型守卫原语：跨进程载荷收窄的最小语义单元，供 shared 各契约模块复用。
 * 复用约定：零依赖纯函数，宿主与 Webview 均可引用；同名语义只有一处实现，避免口径漂移。
 * 关键约束：非空串与非空白串是两个不同语义——前者只要求长度大于零，后者要求 trim 后仍有内容，
 * 调用方必须按业务语义选择，不得互换。
 */

/** 非空字符串：长度大于零，空白串合法 */
export function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0
}

/** 非空白字符串：trim 后仍有内容 */
export function isNonBlankString(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0
}

/** 有限数值：拒绝 NaN 与 Infinity */
export function isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value)
}

/** 非负整数：块序号与偏移共用 */
export function isNonNegativeInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

/** 对象形态：排除 null 与数组 */
export function isObjectLike(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 白名单成员：值必须是字符串且出现在给定集合中 */
export function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
    if (typeof value !== 'string') {
        return false
    }
    return allowed.some((item) => item === value)
}

/** 可选字段：undefined 合法，否则必须过给定守卫 */
export function isOptional<T>(value: unknown, guard: (v: unknown) => v is T): value is T | undefined {
    return value === undefined || guard(value)
}

/** 整数区间：含端点 */
export function isIntegerInRange(value: unknown, min: number, max: number): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

/** 非空且有上限的数组：每项必须通过给定守卫 */
export function isNonEmptyArrayOf<T>(
    value: unknown,
    guard: (v: unknown) => v is T,
    limit: number,
): value is T[] {
    return Array.isArray(value) && value.length > 0 && value.length <= limit && value.every(guard)
}

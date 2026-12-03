/**
 * 作品文档稳定标识：人物与资料条目共用的确定性散列。
 */

/**
 * 由名称生成稳定标识：对名称做确定性散列并映射到 8 位数字区间，人物与资料条目共用。
 * 关键约束：同一名称每次解析必须得到同一标识（角色卡与设定图文件名不会漂移），且取值落在宿主白名单内；
 * 旧文档里的 char- 前缀标识不再识别，缺少合法标识时按名称散列取号。
 */
function buildStableId(name: string): string {
    let hash = 0
    for (const char of name) {
        hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 90_000_000
    }
    return String(10_000_000 + hash)
}

export { buildStableId }

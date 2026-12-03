/**
 * 作品与卷名校验：跨平台文件名约束，供新建作品、重命名卷与导入作品共用。
 * 复用约定：长度上限取 project.constants 的共享常量，保留名判断不依赖平台 API。
 * 关键约束：调用方须先 trim；非法字符、控制字符、保留名变体与首尾空格/点都拒绝。
 */
import { MAX_PROJECT_NAME_LENGTH } from './project.constants'

/** Windows 保留设备名：这些名字作为目录名在 Windows 上不可创建 */
const WINDOWS_RESERVED_NAMES: readonly string[] = [
    'CON',
    'COM¹',
    'COM²',
    'COM³',
    'LPT¹',
    'LPT²',
    'LPT³',
    'PRN',
    'AUX',
    'NUL',
    'COM1',
    'COM2',
    'COM3',
    'COM4',
    'COM5',
    'COM6',
    'COM7',
    'COM8',
    'COM9',
    'LPT1',
    'LPT2',
    'LPT3',
    'LPT4',
    'LPT5',
    'LPT6',
    'LPT7',
    'LPT8',
    'LPT9',
]

/** 文件名与目录名中不可出现的字符（Windows 与各平台通用的最小集合） */
const ILLEGAL_NAME_CHARS = ['\\', '/', ':', '*', '?', '"', '<', '>', '|']

/** 是否含控制字符：不可见字符会污染文件系统与展示 */
function hasControlChar(value: string): boolean {
    return [...value].some((char) => /\p{Cc}/u.test(char))
}

/**
 * 名称通用校验：合法返回 null，非法返回可直接展示给用户的原因（label 用于拼装文案）。
 * 关键约束：调用方须先 trim；空名、超长、非法字符、控制字符、`.`/`..`、
 * 首空格或以空格/点结尾、Windows 保留名（含以扩展名形式出现的变体）一律拒绝。
 */
function validateName(name: string, label: string): string | null {
    if (name.length === 0) {
        return `${label}不能为空`
    }
    if (name.length > MAX_PROJECT_NAME_LENGTH) {
        return `${label}不能超过 ${String(MAX_PROJECT_NAME_LENGTH)} 个字符`
    }
    if (ILLEGAL_NAME_CHARS.some((char) => name.includes(char)) || hasControlChar(name)) {
        return `${label}不能包含 \\ / : * ? " < > | 等非法字符`
    }
    if (name === '.' || name === '..') {
        return `${label}不能为 . 或 ..`
    }
    if (name.startsWith(' ') || name.endsWith(' ') || name.endsWith('.')) {
        return `${label}不能以空格开头，也不能以空格或点结尾`
    }
    const baseName = (name.split('.')[0] ?? '').replace(/[ .]+$/u, '').toUpperCase()
    if (WINDOWS_RESERVED_NAMES.includes(baseName)) {
        return `${label}不能使用系统保留名：${name}`
    }
    return null
}

/** 校验作品名：同时作为目录名，规则与卷名一致，仅文案不同 */
export function validateProjectName(name: string): string | null {
    return validateName(name, '作品名')
}

/** 校验卷名：只用于卷目录名的可读部分，序号前缀由宿主保留 */
export function validateVolumeName(name: string): string | null {
    return validateName(name, '卷名')
}

/**
 * 生成重命名后的卷目录名：保留原目录的序号前缀，替换可读部分。
 * 原目录无序号前缀时新目录也不带前缀，避免凭空造出排序号。
 */
export function buildRenamedVolumeDirName(currentDirName: string, name: string): string {
    const matched = /^(\d+)(?:[-_.、\s])/.exec(currentDirName)
    return matched?.[1] === undefined ? name : `${matched[1]}-${name}`
}

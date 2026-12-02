/**
 * 公众号模块感知边界：图文页感知工作流区并在未选账号时补齐宿主当前账号。
 * 复用约定：读源码文本做结构断言，与 dashboardRouting 的既有静态检查同一手法，不启动 Webview。
 * 关键约束：图文页必须同时具备模块同步与宿主当前账号补齐，否则工作流分区取数无作用域；
 * 已选定则跳过写入，避免重复设置宿主当前账号。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** 读取源文件文本：路径相对仓库根，测试在工作区根运行 */
function readSource(relativePath: string): string {
    return readFileSync(relativePath, 'utf8')
}

describe('公众号模块感知边界', () => {
    it('图文页感知工作流区：保留模块同步', () => {
        const source = readSource('src/dashboard/wechat/DashboardWechat.tsx')
        expect(source).toContain('useWechatModuleSync()')
    })

    it('图文页在未选账号时补齐宿主当前账号，已选定则跳过', () => {
        const source = readSource('src/dashboard/wechat/DashboardWechat.tsx')
        expect(source).toContain('selectedId !== null')
        expect(source).toContain('void selectAccount(first.id)')
    })
})

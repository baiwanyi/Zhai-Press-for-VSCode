/**
 * Vitest 配置：独立于 vite.config.mjs（不引入 tailwind / react 插件，避免与 webview 构建链路耦合）。
 * 复用约定：别名与 tsconfig 保持一致（@components → resources/shadcn、@modules → src/modules、
 * @resources → resources、@shared → src/shared、@webview → src）；`vscode` 在测试中解析到测试桩，
 * 使宿主代码可在 Node 下加载。
 * 约束：用例集中在 __tests__（桩位于 __tests__/stubs），扫描 *.test.ts 与 *.test.tsx；全局环境固定为 node，
 * 需要 DOM 的用例在文件首行以 `// @vitest-environment jsdom` 单独声明，不在此处整体切换，
 * 以免宿主侧用例意外拿到 window 而掩盖对 Node API 的错误依赖。
 */
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const componentsDir = fileURLToPath(new URL('./resources/shadcn', import.meta.url))
const modulesDir = fileURLToPath(new URL('./src/modules', import.meta.url))
const resourcesDir = fileURLToPath(new URL('./resources', import.meta.url))
const sharedDir = fileURLToPath(new URL('./src/shared', import.meta.url))
const appDir = fileURLToPath(new URL('./src', import.meta.url))
const vscodeStub = fileURLToPath(new URL('./__tests__/stubs/vscode.ts', import.meta.url))

export default defineConfig({
    resolve: {
        alias: {
            '@components': componentsDir,
            '@modules': modulesDir,
            '@resources': resourcesDir,
            '@shared': sharedDir,
            '@webview': appDir,
            vscode: vscodeStub,
        },
    },
    // 不显式配置转换选项：Vite 8 的转换器已切到 oxc，esbuild 字段会被忽略并告警，
    // tsx 用例的 JSX 运行时由 tsconfig 的 jsx: react-jsx 决定，无需在此重复声明
    test: {
        include: ['__tests__/**/*.test.{ts,tsx}'],
        // 云函数测试与宿主测试环境不同（需要 @cloudbase/js-sdk 的桩、串行执行），
        // 由 cloudbase/vitest*.config.mts 独立运行，此处排除以免同一批用例跑两遍且报错
        exclude: ['**/node_modules/**', '**/dist/**', '__tests__/cloudbase/**'],
        environment: 'node',
        restoreMocks: true,
        // 关闭文件系统模块缓存：其缓存目录固定在 node_modules/.vitest-cache，
        // 依赖变更后启动时的完整性清理会一次性删除上千个文件，本机安全策略会拦截该批量删除并中断测试；
        // 关掉后每次全量转换模块，仅慢几秒，换取测试一定能跑起来
        fsModuleCache: false,
    },
})

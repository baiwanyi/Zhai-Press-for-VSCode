/**
 * Webview 可触发的宿主命令白名单：各视图 Provider 共用，避免任意命令被 Webview 执行。
 * 约束：仅收录「用户主动点击、无破坏性、无需参数」的命令；新增命令须评估越权风险后再登记。
 */
export const WEBVIEW_ALLOWED_COMMANDS: ReadonlySet<string> = new Set([
    // 索引维护
    'zhai.rebuildIndex',
    'zhai.showIndexStatus',
    'zhai.exportDiagnostics',
    // 设置
    'zhai.openSettings',
    // CloudBase：未配置环境时启用并部署云函数
    'zhai.cloudbase.enable',
    // 面板跳转
    'zhai.openDashboard',
    'zhai.openAiChat',
    // AI 对话：未登录时面板内的「登录」按钮经 host/command 触发浏览器授权
    'zhai.ai.loginCodebuddy',
    // 设备绑定：云开发信息卡片未绑定时，插件内生成配对码并直接绑定
    'zhai.cloudbase.bindDevice',
    'zhai.cloudbase.createPairingCodeAndBind',
    // 校对：AI 特征检测未配置密钥时，页面内按钮弹出宿主输入框
    'zhai.proofread.setZhuqueKey',
    // 生图：提示词面板空态里打开预览图库目录，便于用户放入自备图片
    'zhai.prompt.openImageDir',
])

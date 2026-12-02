/**
 * 云开发信息卡片宿主协议桥：把 Webview 侧的宿主请求与状态订阅收敛到一处，
 * 卡片控制器只消费语义方法，不直接持有 bridge 的方法名、超时与通道细节。
 * 复用约定：请求统一走 @shared/utils/bridge 的 request / onState，方法名受 HostMethodName 约束；
 * 不缓存令牌、不解析云端原始响应，只做方法名到语义方法的映射。
 * 关键约束：host/command 仅在白名单内命令上调用；本 Hook 不做状态管理与挂载判定，
 * 调用方须自行跳过卸载后的回写。
 */
'use client'

import { useCallback, useMemo } from 'react'
import type { CloudbaseHealthPayload, CloudbaseInfoPayload, CloudbaseStatusPayload } from '@shared/types/cloudbase'
import { onState, request } from '@shared/utils/bridge'

/** 云开发请求超时：与云函数 60 秒超时留 5 秒余量 */
const REQUEST_TIMEOUT_MS = 65_000
/** 宿主命令超时：包含 CLI 登录、部署与初始化，留足用户交互时间 */
const HOST_COMMAND_TIMEOUT_MS = 300_000

/** 启用 CloudBase：宿主白名单已在 webviewCommands 登记 */
const ENABLE_CLOUDBASE_COMMAND = 'zhai.cloudbase.enable'

/** 云开发卡片可用的宿主能力 */
export interface CloudbaseBridge {
    readonly loadInfo: (force: boolean) => Promise<CloudbaseInfoPayload>
    readonly loadStatus: () => Promise<CloudbaseStatusPayload>
    readonly checkHealth: () => Promise<CloudbaseHealthPayload>
    readonly enableCloudbase: () => Promise<void>
    /** 订阅宿主 cloudbase 通道变化，返回取消订阅函数 */
    readonly subscribeCloudbaseState: (listener: () => void) => () => void
}

export function useCloudbaseBridge(): CloudbaseBridge {
    const loadInfo = useCallback(
        (force: boolean): Promise<CloudbaseInfoPayload> =>
            request<CloudbaseInfoPayload>(
                'cloudbase/info',
                force ? { force: true } : undefined,
                REQUEST_TIMEOUT_MS,
            ),
        [],
    )

    const loadStatus = useCallback(
        (): Promise<CloudbaseStatusPayload> => request<CloudbaseStatusPayload>('cloudbase/status'),
        [],
    )

    const checkHealth = useCallback(
        (): Promise<CloudbaseHealthPayload> => request<CloudbaseHealthPayload>('cloudbase/health'),
        [],
    )

    const enableCloudbase = useCallback(
        async (): Promise<void> => {
            await request('host/command', ENABLE_CLOUDBASE_COMMAND, HOST_COMMAND_TIMEOUT_MS)
        },
        [],
    )

    const subscribeCloudbaseState = useCallback(
        (listener: () => void): (() => void) =>
            onState((message) => {
                if (message.channel === 'cloudbase') listener()
            }),
        [],
    )

    return useMemo(
        () => ({ loadInfo, loadStatus, checkHealth, enableCloudbase, subscribeCloudbaseState }),
        [loadInfo, loadStatus, checkHealth, enableCloudbase, subscribeCloudbaseState],
    )
}

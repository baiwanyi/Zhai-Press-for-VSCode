/**
 * 账号管理页（工作流 · 公众号）：账号列表、添加与编辑、账号别名、同步重试、设备绑定与删除。
 * 复用约定：数据与动作经 dashboard/wechat/hooks 的 useWechatAccounts 下发（与仪表盘同一份口径），
 * 列表、弹窗与二维码沿用 dashboard/wechat/layout 的既有组件，不另写一套展示。
 * 关键约束：账号保存后由宿主自动同步至中转平台，同步失败的账号不可作为可用账号调用；
 * 设备绑定走 cloudbase/device/pair，客户端全程不接触 AppSecret；
 * 未选账号也能进入本页——账号为空时正是从这里新增、填写别名并同步。
 */
import { Link2, Plus } from 'lucide-react'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { CLOUDBASE_DEVICE_METHODS } from '@shared/types/cloudbaseDeviceMethods'
import type { WechatAccountSummary } from '@shared/types/wechat'
import { request } from '@shared/utils/bridge'
import { toastError } from '@shared/utils/error'
import { AlertDialog } from '@webview/components/AlertDialog'
import { AppAction, AppContent, AppDescription, AppFooter, AppHeader, AppPage, AppTitle } from '@webview/components/AppPage'
import { Button } from '@webview/components/Button'
import { useRemountDialog } from '@webview/dashboard/wechat/hooks/useRemountDialog'
import { useWechatAccounts } from '@webview/dashboard/wechat/hooks/useWechatAccounts'
import type { WechatAccountFormInput } from '@webview/dashboard/wechat/hooks/useWechatAccounts'
import { WechatAccountAliasDialog } from '@webview/dashboard/wechat/layout/WechatAccountAliasDialog'
import { WechatAccountDialog } from '@webview/dashboard/wechat/layout/WechatAccountDialog'
import { WechatAccountList } from '@webview/dashboard/wechat/layout/WechatAccountList'
import { WechatQrcodeDialog } from '@webview/dashboard/wechat/layout/WechatQrcodeDialog'
import type { JSX } from 'react'
import { DeviceBindDialog } from '../../../dashboard/cloudbase/DeviceBindDialog'

export function WechatAccountPage(): JSX.Element {
    const {
        accounts,
        selectedId,
        status,
        error,
        isMutating,
        testingIds,
        reload,
        createAccount,
        updateAccount,
        saveCredentials,
        syncAccount,
        removeAccount,
        testAccount,
        selectAccount,
    } = useWechatAccounts()
    const accountDialog = useRemountDialog()
    const aliasDialog = useRemountDialog()
    const bindDialog = useRemountDialog()
    /** 账号弹窗的编辑目标：null 为新建 */
    const [dialogAccount, setDialogAccount] = useState<WechatAccountSummary | null>(null)
    /** 账号别名弹窗的目标：非 null 即打开 */
    const [aliasTarget, setAliasTarget] = useState<WechatAccountSummary | null>(null)
    /** 待删除账号：非 null 即打开确认弹窗 */
    const [pendingRemove, setPendingRemove] = useState<WechatAccountSummary | null>(null)
    /** 关注二维码目标账号 */
    const [qrcodeTarget, setQrcodeTarget] = useState<WechatAccountSummary | null>(null)
    const accountCount = status === 'ready' ? accounts.length : 0

    const openCreate = useCallback((): void => {
        setDialogAccount(null)
        accountDialog.open()
    }, [accountDialog])

    const openEdit = useCallback(
        (account: WechatAccountSummary): void => {
            setDialogAccount(account)
            accountDialog.open()
        },
        [accountDialog],
    )

    /** 提交账号设置：成功后关闭弹窗，失败保持打开让用户就地修正 */
    const handleSubmit = useCallback(
        async (input: WechatAccountFormInput): Promise<boolean> => {
            const isSaved =
                dialogAccount === null
                    ? (await createAccount(input)) !== null
                    : await updateAccount({ ...input, id: dialogAccount.id })
            if (isSaved) {
                accountDialog.setOpen(false)
            }
            return isSaved
        },
        [accountDialog, createAccount, dialogAccount, updateAccount],
    )

    const openAlias = useCallback(
        (account: WechatAccountSummary): void => {
            setAliasTarget(account)
            aliasDialog.open()
        },
        [aliasDialog],
    )

    /** 保存账号别名：宿主会顺带鉴权并同步至中转平台 */
    const handleAliasSubmit = useCallback(
        async (input: { appId: string }): Promise<boolean> => {
            if (aliasTarget === null) {
                return false
            }
            const isSaved = await saveCredentials({ id: aliasTarget.id, ...input })
            if (isSaved) {
                setAliasTarget(null)
            }
            return isSaved
        },
        [aliasTarget, saveCredentials],
    )

    /** 设备绑定：配对与凭据落盘全在宿主侧，成功后提示即可 */
    const handleBind = useCallback(
        async (input: { pairingCode: string; deviceName: string }): Promise<boolean> => {
            try {
                await request(CLOUDBASE_DEVICE_METHODS.pair, input)
                toast.success('设备已绑定：账号同步与业务调用现在可用')
                bindDialog.setOpen(false)
                await reload()
                return true
            } catch (cause) {
                toastError(cause)
                return false
            }
        },
        [bindDialog, reload],
    )

    const handleConfirmRemove = useCallback((): void => {
        if (pendingRemove === null) {
            return
        }
        const target = pendingRemove
        setPendingRemove(null)
        void removeAccount(target.id)
    }, [pendingRemove, removeAccount])

    return (
        <>
            <AppPage>
                <AppHeader>
                    <AppTitle>账号管理</AppTitle>
                    <AppAction>
                        <Button
                            variant="outline"
                            disabled={isMutating}
                            onClick={() => bindDialog.open()}
                            tooltip="用配对码绑定本机设备"
                        >
                            <Link2 data-icon="inline-start" />
                            绑定设备
                        </Button>
                    </AppAction>
                    <AppDescription>
                        {accountCount > 0
                            ? `${String(accountCount)} 个账号 · 保存后自动同步，同步失败的账号不可调用`
                            : '先绑定设备并添加账号，填写账号别名后会自动同步至中转平台'}
                    </AppDescription>
                </AppHeader>
                <AppContent isScrollable>
                    <WechatAccountList
                        accounts={accounts}
                        selectedId={selectedId}
                        status={status}
                        error={error}
                        testingIds={testingIds}
                        isAddDisabled={isMutating}
                        onOpen={(id) => void selectAccount(id)}
                        onAdd={openCreate}
                        onEdit={openEdit}
                        onEditCredentials={openAlias}
                        onTest={(id) => void testAccount(id)}
                        onSync={(id) => void syncAccount(id)}
                        onShowQrcode={setQrcodeTarget}
                        onOpenBackend={() => {
                            void request('host/openExternal', 'wechatMp').catch(toastError)
                        }}
                        onRemove={setPendingRemove}
                        onRetry={() => void reload()}
                    />
                </AppContent>
                <AppFooter className="pt-2">
                    <Button
                        size="icon-xs"
                        variant="primary"
                        disabled={isMutating}
                        tooltip="添加账号"
                        aria-label="添加账号"
                        onClick={openCreate}
                    >
                        <Plus />
                    </Button>
                </AppFooter>
            </AppPage>

            <WechatAccountDialog
                key={accountDialog.key}
                open={accountDialog.isOpen}
                account={dialogAccount}
                isSubmitting={isMutating}
                onOpenChange={accountDialog.setOpen}
                onSubmit={handleSubmit}
            />

            {aliasTarget !== null && (
                <WechatAccountAliasDialog
                    key={aliasDialog.key}
                    open={aliasDialog.isOpen}
                    account={aliasTarget}
                    isSubmitting={isMutating}
                    onOpenChange={(open) => {
                        if (!open) {
                            setAliasTarget(null)
                        }
                    }}
                    onSubmit={handleAliasSubmit}
                />
            )}

            <DeviceBindDialog
                key={bindDialog.key}
                open={bindDialog.isOpen}
                isSubmitting={isMutating}
                onOpenChange={bindDialog.setOpen}
                onSubmit={handleBind}
            />

            {qrcodeTarget !== null && (
                <WechatQrcodeDialog
                    account={qrcodeTarget}
                    onOpenChange={(open) => {
                        if (!open) {
                            setQrcodeTarget(null)
                        }
                    }}
                />
            )}

            <AlertDialog
                open={pendingRemove !== null}
                title="删除公众号账号"
                description={
                    pendingRemove === null
                        ? ''
                        : `将删除「${pendingRemove.name}」的本地配置与历史密钥残留，公众号后台的内容不受影响。`
                }
                confirmLabel="删除"
                isDestructive
                isSubmitting={isMutating}
                onOpenChange={(open) => {
                    if (!open) {
                        setPendingRemove(null)
                    }
                }}
                onConfirm={handleConfirmRemove}
            />
        </>
    )
}

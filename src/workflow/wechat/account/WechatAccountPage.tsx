/**
 * 账号管理页（工作流 · 公众号）：账号列表、添加与编辑、同步重试、关注二维码与删除。
 * 复用约定：数据与动作经 dashboard/wechat/hooks 的 useWechatAccounts 下发，
 * 列表、弹窗与二维码复用 account/layout 下的组件；账号资料与凭据由同一个弹窗一次提交。
 * 关键约束：AppID 与 AppSecret 只在提交时短暂出现，宿主转发云端加密落库并换取 access_token；
 * 同步失败的账号不可作为可用账号调用；未选账号也能进入本页添加第一个公众号。
 */
import { Plus } from 'lucide-react'
import { useCallback, useState } from 'react'
import type { WechatAccountSummary } from '@shared/types/wechat'
import { request } from '@shared/utils/bridge'
import { AlertDialog } from '@webview/components/AlertDialog'
import { AppAction, AppContent, AppDescription, AppHeader, AppPage, AppTitle } from '@webview/components/AppPage'
import { Button } from '@webview/components/Button'
import { toastError } from '@webview/components/Toast'
import { useWechatAccounts } from '@webview/dashboard/wechat/hooks/useWechatAccounts'
import type { WechatAccountFormInput } from '@webview/dashboard/wechat/hooks/useWechatAccounts'
import { useRemountDialog } from '@webview/hooks/useRemountDialog'
import { WechatAccountDialog } from './layout/WechatAccountDialog'
import { WechatAccountList } from './layout/WechatAccountList'
import { WechatQrcodeDialog } from './layout/WechatQrcodeDialog'
import type { JSX } from 'react'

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
        syncAccount,
        removeAccount,
        testAccount,
        selectAccount,
    } = useWechatAccounts()
    const accountDialog = useRemountDialog()
    /** 账号弹窗的编辑目标：null 为新建 */
    const [dialogAccount, setDialogAccount] = useState<WechatAccountSummary | null>(null)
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

    /** 提交账号表单：成功后关闭弹窗，失败保持打开让用户就地修正 */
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
                            size="icon"
                            disabled={isMutating}
                            tooltip="添加账号"
                            aria-label="添加账号"
                            onClick={openCreate}
                        >
                            <Plus />
                        </Button>
                    </AppAction>
                    <AppDescription>
                        {accountCount > 0
                            ? `${String(accountCount)} 个账号 · 保存后自动同步，同步失败的账号不可调用`
                            : '先添加账号并填写 AppID 与 AppSecret，保存后自动同步至云开发服务器'}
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
            </AppPage>

            <WechatAccountDialog
                key={accountDialog.key}
                open={accountDialog.isOpen}
                account={dialogAccount}
                isSubmitting={isMutating}
                onOpenChange={accountDialog.setOpen}
                onSubmit={handleSubmit}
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
                        : `将删除「${pendingRemove.name}」的本地配置，公众号后台的内容与云端凭据不受影响。`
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

/**
 * 图文二维码弹窗：把群发后的文章永久链接渲染成二维码，供读者用手机扫码打开。
 * 复用约定：骨架取 components/Dialog，加载与失败态取 blocks/Empty，重试按钮取 components/Button，
 * 复制链接走 shared/utils/clipboard；二维码本身由宿主生成 data URI（Webview 的 CSP 不放行微信图片域名）。
 * 关键约束：二维码内容只有文章永久链接，未群发的图文没有可扫码地址，由宿主拒绝、弹窗展示原因并允许重试；
 * 取图异步且依赖网络，失败保留弹窗而不是静默关闭；load 必须稳定（调用方用 useCallback 绑定图文），
 * 否则每次渲染都会重新发起请求。
 */
import { Copy, QrCode } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { WechatMaterialNewsQrcodeResult } from '@shared/types/wechat'
import { copyWithToast } from '@shared/utils/clipboard'
import { Empty } from '@webview/blocks/Empty'
import { Button } from '@webview/components/Button'
import { Dialog } from '@webview/components/Dialog'
import type { JSX } from 'react'

interface MaterialQrcodeDialogProps {
    /** 弹窗标题里的图文名 */
    title: string
    /** 取二维码：调用方把账号与图文绑在闭包里 */
    load: () => Promise<WechatMaterialNewsQrcodeResult | null>
    onOpenChange: (open: boolean) => void
}

export function MaterialQrcodeDialog({ title, load, onOpenChange }: MaterialQrcodeDialogProps): JSX.Element {
    const [result, setResult] = useState<WechatMaterialNewsQrcodeResult | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        let isActive = true
        void load().then((next) => {
            if (!isActive) {
                return
            }
            if (next === null) {
                // 失败原因已由数据层 toast 提示，这里给一句可重试的兜底文案
                setError('二维码暂时无法生成，请稍后重试')
                return
            }
            setResult(next)
        })
        return (): void => {
            isActive = false
        }
    }, [attempt, load])

    return (
        <Dialog
            open
            title="二维码访问"
            description={`扫码在手机上打开「${title}」`}
            showFooter={false}
            onOpenChange={onOpenChange}
        >
            {error !== null ? (
                <Empty title="二维码生成失败" description={error} icon={QrCode}>
                    <Button
                        variant="outline"
                        onClick={() => {
                            setError(null)
                            setAttempt((previous) => previous + 1)
                        }}
                    >
                        重试
                    </Button>
                </Empty>
            ) : result === null ? (
                <Empty title="正在生成二维码" icon={QrCode} isLoading />
            ) : (
                <div className="flex flex-col items-center gap-3">
                    <img src={result.dataUrl} alt={`${title}的二维码`} className="size-56 rounded-lg bg-white p-2" />
                    <p className="max-w-full truncate text-center text-xs text-muted-foreground">{result.url}</p>
                    <Button
                        size="xs"
                        variant="outline"
                        tooltip="复制文章地址"
                        onClick={() => void copyWithToast(result.url, '已复制文章地址')}
                    >
                        <Copy data-icon="inline-start" />
                        复制链接
                    </Button>
                </div>
            )}
        </Dialog>
    )
}

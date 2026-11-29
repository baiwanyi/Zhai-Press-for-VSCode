/**
 * 素材上传面板：从生图结果、在线图库或本地上传里挑一张图片，点选即上传为公众号永久素材。
 * 复用约定：面板骨架取 components/ImagePicker 的 ImagePickerPopover，来源清单与上传入口取 useImagePickerSources，
 * 触发器由页面注入（页脚的「上传图片」按钮），本组件只负责开合、格式过滤与上传结果处理。
 * 关键约束：只接受 jpg/png，与宿主素材接口的口径一致，其余格式在面板里就滤掉；
 * 选中即刻上传、成功才收起面板——失败时保留面板，用户可以直接换一张重试；
 * 上传与挑文件进行中禁用网格与上传按钮，避免连点并发占用平台配额。
 */
import { useCallback, useState } from 'react'
import { ImagePickerPopover } from '@webview/components/ImagePicker'
import { useImagePickerSources } from '@webview/hooks/useImagePickerSources'
import type { ImagePickerItem } from '@webview/hooks/useImagePickerSources'
import type { JSX, ReactNode } from 'react'

/** 素材接口只接受 jpg/png：面板里就把 gif 与 webp 滤掉，避免选中后才被宿主拒绝 */
const IMAGE_EXTENSION = /\.(png|jpe?g)$/iu

/** 三个来源的加载顺序：本地上传是主路径，先让它出现在标签栏首位 */
const PICKER_KINDS = ['upload', 'stock', 'generate'] as const

interface MaterialImagePickerProps {
    /** 素材上传在途：禁用整个面板，避免重复提交 */
    isUploading: boolean
    /** 上传选中图片：返回是否成功，成功后面板自动收起 */
    onUpload: (path: string) => Promise<boolean>
    /** 面板触发器：由页面提供，通常是页脚的「上传图片」按钮 */
    trigger: ReactNode
}

export function MaterialImagePicker({ isUploading, onUpload, trigger }: MaterialImagePickerProps): JSX.Element {
    const [isOpen, setIsOpen] = useState(false)
    const { sources, pickFiles, isUploading: isPicking } = useImagePickerSources(IMAGE_EXTENSION, PICKER_KINDS)

    /** 选中一张即上传：成功收起面板，失败留在面板里让用户重选 */
    const handleSelect = useCallback(
        (item: ImagePickerItem): void => {
            void onUpload(item.path).then((isUploaded) => {
                if (isUploaded) {
                    setIsOpen(false)
                }
            })
        },
        [onUpload],
    )

    return (
        <ImagePickerPopover
            open={isOpen}
            onOpenChange={setIsOpen}
            trigger={trigger}
            title="上传为永久素材"
            description="点选一张图片即上传到公众号素材库；同一张图重复选择不会重复上传。"
            sources={sources}
            selectedPaths={[]}
            isUploading={isPicking}
            disabled={isUploading}
            align="end"
            onUpload={pickFiles}
            onSelect={handleSelect}
        />
    )
}

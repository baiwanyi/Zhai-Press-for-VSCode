/**
 * 作品骨架编排：在作品文档后追加默认卷首章，保证详情页一进入就有可写章节。
 * 复用约定：文档模板取 project.templates，目录与章节命名取 project.constants/project.naming。
 */
import type { PressAudience } from '@shared/types/press'
import { PROJECT_CHAPTER_DIR } from './project.constants'
import { buildChapterFileName, buildChapterSkeleton, DEFAULT_VOLUME_DIR, DEFAULT_VOLUME_ORDER } from './project.naming'
import { buildProjectDocuments, type ProjectSkeletonFile } from './project.templates'

/** 生成作品骨架文件清单：顺序固定，README 始终在首位，默认卷首章在末位 */
export function buildProjectSkeleton(name: string, audience: PressAudience): ProjectSkeletonFile[] {
    return [
        ...buildProjectDocuments(name, audience),
        {
            relativePath: `${PROJECT_CHAPTER_DIR}/${DEFAULT_VOLUME_DIR}/${buildChapterFileName(DEFAULT_VOLUME_ORDER)}`,
            content: buildChapterSkeleton(DEFAULT_VOLUME_ORDER),
        },
    ]
}

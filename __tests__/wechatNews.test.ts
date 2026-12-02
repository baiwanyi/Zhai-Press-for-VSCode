/**
 * 推送图文与文章契约的单元测试：覆盖文本规整、平台上限与请求收窄。
 * 纯函数测试，不触网、不落库、不弹选择器；图文服务里的导入流程依赖 vscode 与索引库，留待集成验证。
 * 断言集中在「哪些输入被拒绝」与「截断是否发生」两处，避免只验证快乐路径。
 */
import { describe, expect, it } from 'vitest'
import {
    isWechatArticleBody,
    isWechatArticleCoverRequest,
    isWechatArticleCreateRequest,
    isWechatNewsDocPath,
    isWechatArticleImportRequest,
    isWechatArticleMetaRequest,
    isWechatArticleMoveRequest,
    isWechatArticleOpenRequest,
    isWechatArticleQuickCreateRequest,
    isWechatArticleRemoveRequest,
    isWechatArticleUpdateRequest,
    isWechatNewsChangedEvent,
    isWechatNewsCreateRequest,
    isWechatNewsDetailRequest,
    isWechatNewsRemoveRequest,
    isWechatNewsRequest,
    readWechatArticleAuthor,
    readWechatArticleDigest,
    readWechatArticleTitle,
    WECHAT_ARTICLE_AUTHOR_MAX,
    WECHAT_ARTICLE_BODY_MAX,
    WECHAT_ARTICLE_DIGEST_MAX,
    WECHAT_ARTICLE_TITLE_MAX,
    isWechatCoverPreviewRequest,
    isWechatCoverSourceRequest,
    isWechatNewsMergeRequest,
    isWechatNewsRemoveBatchRequest,
    isWechatAccountAuthFailureEvent,
    isWechatMaterialRemoveRequest,
    isWechatPublishProgress,
} from '../src/shared/types/wechat'

/** 合法账号与图文 id：与宿主生成的短 id 同形态 */
const ACCOUNT_ID = 'acc-1a2b3c4d5e'
const NEWS_ID = 'iss-1a2b3c4d5e'
/** 第二个图文 id：合并用例需要区分源与目标 */
const OTHER_NEWS_ID = 'iss-6f7a8b9c0d'
const ARTICLE_ID = 'art-1a2b3c4d5e'

describe('文本规整', () => {
    it('标题折叠空白并截断到 64 字', () => {
        expect(readWechatArticleTitle('  多行\n标题  ')).toBe('多行 标题')
        expect(readWechatArticleTitle('a'.repeat(WECHAT_ARTICLE_TITLE_MAX + 5))).toHaveLength(WECHAT_ARTICLE_TITLE_MAX)
    })

    it('作者截断到 8 字', () => {
        expect(readWechatArticleAuthor('某某某某某某某某某某')).toHaveLength(WECHAT_ARTICLE_AUTHOR_MAX)
    })

    it('摘要折叠换行并截断到 120 字', () => {
        expect(readWechatArticleDigest('第一行\n第二行')).toBe('第一行 第二行')
        expect(readWechatArticleDigest('b'.repeat(WECHAT_ARTICLE_DIGEST_MAX + 5))).toHaveLength(
            WECHAT_ARTICLE_DIGEST_MAX,
        )
    })

    it('非字符串输入回落空串，由调用方判空', () => {
        expect(readWechatArticleTitle(undefined)).toBe('')
        expect(readWechatArticleAuthor(123)).toBe('')
    })
})

describe('isWechatArticleBody', () => {
    it('恰好等于上限时通过，超出即拒绝', () => {
        expect(isWechatArticleBody('a'.repeat(WECHAT_ARTICLE_BODY_MAX))).toBe(true)
        expect(isWechatArticleBody('a'.repeat(WECHAT_ARTICLE_BODY_MAX + 1))).toBe(false)
    })

    it('非字符串一律拒绝', () => {
        expect(isWechatArticleBody(undefined)).toBe(false)
    })
})

describe('图文请求收窄', () => {
    it('按账号列举图文要求合法 accountId', () => {
        expect(isWechatNewsRequest({ accountId: ACCOUNT_ID })).toBe(true)
        expect(isWechatNewsRequest({ accountId: 'ACC-1' })).toBe(false)
        expect(isWechatNewsRequest({})).toBe(false)
    })

    it('新建图文只认归属账号', () => {
        expect(isWechatNewsCreateRequest({ accountId: ACCOUNT_ID })).toBe(true)
        expect(isWechatNewsCreateRequest({})).toBe(false)
        expect(isWechatNewsCreateRequest({ accountId: 'ACC-1' })).toBe(false)
    })

    it('详情与删除共用图文 id 收窄', () => {
        expect(isWechatNewsDetailRequest({ id: NEWS_ID })).toBe(true)
        expect(isWechatNewsRemoveRequest({ id: NEWS_ID })).toBe(true)
        expect(isWechatNewsRemoveRequest({ id: 'iss/../x' })).toBe(false)
    })
})

describe('图文变更广播收窄', () => {
    it('只认 newsChanged 与合法图文 id', () => {
        expect(isWechatNewsChangedEvent({ kind: 'newsChanged', newsId: NEWS_ID })).toBe(true)
        expect(isWechatNewsChangedEvent({ kind: 'newsChanged', newsId: 'iss/../x' })).toBe(false)
        expect(isWechatNewsChangedEvent({ kind: 'authFailure', newsId: NEWS_ID })).toBe(false)
        expect(isWechatNewsChangedEvent({ newsId: NEWS_ID })).toBe(false)
    })
})

describe('文章请求收窄', () => {
    it('新建文章：标题必填，正文可缺省', () => {
        expect(isWechatArticleCreateRequest({ newsId: NEWS_ID, title: '标题' })).toBe(true)
        expect(isWechatArticleCreateRequest({ newsId: NEWS_ID, title: '   ' })).toBe(false)
        expect(isWechatArticleCreateRequest({ newsId: NEWS_ID })).toBe(false)
    })

    it('新建文章：正文超限时拒绝', () => {
        expect(
            isWechatArticleCreateRequest({
                newsId: NEWS_ID,
                title: '标题',
                body: 'a'.repeat(WECHAT_ARTICLE_BODY_MAX + 1),
            }),
        ).toBe(false)
    })

    it('更新文章：正文必填', () => {
        expect(isWechatArticleUpdateRequest({ id: ARTICLE_ID, title: '标题', body: '' })).toBe(true)
        expect(isWechatArticleUpdateRequest({ id: ARTICLE_ID, title: '标题' })).toBe(false)
    })

    it('留言开关为可选布尔值，类型不符即拒绝', () => {
        expect(isWechatArticleCreateRequest({ newsId: NEWS_ID, title: '标题', allowComment: true })).toBe(true)
        expect(isWechatArticleCreateRequest({ newsId: NEWS_ID, title: '标题', allowComment: 1 })).toBe(false)
        expect(isWechatArticleUpdateRequest({ id: ARTICLE_ID, title: '标题', body: '', allowComment: false })).toBe(
            true,
        )
        expect(isWechatArticleUpdateRequest({ id: ARTICLE_ID, title: '标题', body: '', allowComment: 'yes' })).toBe(
            false,
        )
    })

    it('鉴权失败广播逐字段收窄', () => {
        const valid = {
            kind: 'authFailure',
            accountId: ACCOUNT_ID,
            accountName: '主号',
            errorCode: 40164,
            message: 'IP 不在白名单',
        }
        expect(isWechatAccountAuthFailureEvent(valid)).toBe(true)
        expect(isWechatAccountAuthFailureEvent({ ...valid, accountName: '' })).toBe(false)
        expect(isWechatAccountAuthFailureEvent({ ...valid, kind: 'other' })).toBe(false)
        expect(isWechatAccountAuthFailureEvent({ ...valid, errorCode: '40164' })).toBe(false)
        expect(isWechatAccountAuthFailureEvent({ ...valid, message: '' })).toBe(false)
        expect(isWechatAccountAuthFailureEvent(null)).toBe(false)
    })

    it('素材删除要求账号与素材 id 均合法', () => {
        expect(isWechatMaterialRemoveRequest({ accountId: ACCOUNT_ID, id: 'mat-1a2b3c4d5e' })).toBe(true)
        expect(isWechatMaterialRemoveRequest({ accountId: ACCOUNT_ID, id: 'MAT-1' })).toBe(false)
        expect(isWechatMaterialRemoveRequest({ accountId: ACCOUNT_ID })).toBe(false)
        expect(isWechatMaterialRemoveRequest(null)).toBe(false)
    })

    it('封面路径为可选字符串，类型不符即拒绝', () => {
        expect(
            isWechatArticleCreateRequest({
                newsId: NEWS_ID,
                title: '标题',
                coverPath: 'images/202610/cover.png',
            }),
        ).toBe(true)
        expect(isWechatArticleCreateRequest({ newsId: NEWS_ID, title: '标题', coverPath: 1 })).toBe(false)
        expect(
            isWechatArticleUpdateRequest({ id: ARTICLE_ID, title: '标题', body: '', coverPath: 'images/a.png' }),
        ).toBe(true)
        expect(isWechatArticleUpdateRequest({ id: ARTICLE_ID, title: '标题', body: '', coverPath: null })).toBe(false)
    })

    it('删除文章要求合法 id', () => {
        expect(isWechatArticleRemoveRequest({ id: ARTICLE_ID })).toBe(true)
        expect(isWechatArticleRemoveRequest({ id: 1 })).toBe(false)
    })

    it('快速新建与打开文件只要求合法标识', () => {
        expect(isWechatArticleQuickCreateRequest({ newsId: NEWS_ID })).toBe(true)
        expect(isWechatArticleQuickCreateRequest({ newsId: 'bad id' })).toBe(false)
        expect(isWechatArticleQuickCreateRequest({})).toBe(false)
        expect(isWechatArticleOpenRequest({ id: ARTICLE_ID })).toBe(true)
        expect(isWechatArticleOpenRequest({ id: 1 })).toBe(false)
    })

    it('图文文档路径只认 wechat/{时间戳-序号}/{文件}.md', () => {
        expect(isWechatNewsDocPath('wechat/20261102-1530-01/01-标题.md')).toBe(true)
        expect(isWechatNewsDocPath('wechat/20261102-1530-100/08-标题.md')).toBe(true)
        expect(isWechatNewsDocPath('wechat/20261102-1530-01/封面.md')).toBe(true)
        expect(isWechatNewsDocPath('wechat/20261102-1530/01-标题.md')).toBe(false)
        expect(isWechatNewsDocPath('wechat/wx1234567890/post/202611021530/标题.md')).toBe(false)
        expect(isWechatNewsDocPath('notes/202611/随手记.md')).toBe(false)
        expect(isWechatNewsDocPath('wechat/20261102-1530-01/封面.png')).toBe(false)
    })

    it('调整顺序只接受 up / down 两个方向', () => {
        expect(isWechatArticleMoveRequest({ id: ARTICLE_ID, direction: 'up' })).toBe(true)
        expect(isWechatArticleMoveRequest({ id: ARTICLE_ID, direction: 'down' })).toBe(true)
        expect(isWechatArticleMoveRequest({ id: ARTICLE_ID, direction: 'left' })).toBe(false)
        expect(isWechatArticleMoveRequest({ id: ARTICLE_ID })).toBe(false)
        expect(isWechatArticleMoveRequest({ id: 1, direction: 'up' })).toBe(false)
    })

    it('元信息请求 id 必填、标题缺省表示不改，封面与留言类型不符即拒绝', () => {
        expect(isWechatArticleMetaRequest({ id: ARTICLE_ID })).toBe(true)
        expect(isWechatArticleMetaRequest({ id: ARTICLE_ID, title: '标题' })).toBe(true)
        expect(isWechatArticleMetaRequest({ id: ARTICLE_ID, title: '   ' })).toBe(false)
        expect(isWechatArticleMetaRequest({ id: ARTICLE_ID, coverPath: 'images/a.png' })).toBe(true)
        expect(isWechatArticleMetaRequest({ id: ARTICLE_ID, title: '标题', coverPath: null })).toBe(false)
        expect(isWechatArticleMetaRequest({ id: ARTICLE_ID, allowComment: true })).toBe(true)
        expect(isWechatArticleMetaRequest({ id: ARTICLE_ID, allowComment: 1 })).toBe(false)
    })

    it('推送进度载荷逐字段收窄', () => {
        expect(
            isWechatPublishProgress({
                kind: 'progress',
                newsId: NEWS_ID,
                stage: 'render',
                message: '渲染第 1/2 篇',
            }),
        ).toBe(true)
        expect(isWechatPublishProgress({ kind: 'progress', newsId: NEWS_ID, stage: 'nope', message: 'x' })).toBe(false)
        expect(isWechatPublishProgress({ kind: 'progress', newsId: NEWS_ID, stage: 'render', message: '' })).toBe(
            false,
        )
        expect(isWechatPublishProgress({ kind: 'other', newsId: NEWS_ID, stage: 'render', message: 'x' })).toBe(false)
        expect(isWechatPublishProgress(null)).toBe(false)
    })

    it('图文合并要求 1~20 个源图文，且目标不在源列表内', () => {
        expect(isWechatNewsMergeRequest({ ids: [NEWS_ID], targetId: OTHER_NEWS_ID })).toBe(true)
        expect(isWechatNewsMergeRequest({ ids: [], targetId: OTHER_NEWS_ID })).toBe(false)
        expect(isWechatNewsMergeRequest({ ids: [NEWS_ID], targetId: NEWS_ID })).toBe(false)
        expect(
            isWechatNewsMergeRequest({
                ids: Array.from({ length: 21 }, () => NEWS_ID),
                targetId: OTHER_NEWS_ID,
            }),
        ).toBe(false)
        expect(isWechatNewsMergeRequest({ ids: [NEWS_ID], targetId: 'bad id' })).toBe(false)
    })

    it('批量删除只接受 1~50 个合法图文 id', () => {
        expect(isWechatNewsRemoveBatchRequest({ ids: [NEWS_ID] })).toBe(true)
        expect(isWechatNewsRemoveBatchRequest({ ids: [] })).toBe(false)
        expect(isWechatNewsRemoveBatchRequest({ ids: ['bad id'] })).toBe(false)
        expect(isWechatNewsRemoveBatchRequest({ ids: Array.from({ length: 51 }, () => NEWS_ID) })).toBe(false)
    })

    it('封面预览只接受 1~20 个非空路径', () => {
        expect(isWechatCoverPreviewRequest({ paths: ['images/202610/a.png'] })).toBe(true)
        expect(isWechatCoverPreviewRequest({ paths: [] })).toBe(false)
        expect(isWechatCoverPreviewRequest({ paths: [''] })).toBe(false)
        expect(
            isWechatCoverPreviewRequest({ paths: Array.from({ length: 21 }, (_, index) => `a${String(index)}.png`) }),
        ).toBe(false)
    })

    it('封面原图读取只接受非空路径', () => {
        expect(isWechatCoverSourceRequest({ path: 'images/202610/a.png' })).toBe(true)
        expect(isWechatCoverSourceRequest({ path: '   ' })).toBe(false)
        expect(isWechatCoverSourceRequest({ path: 1 })).toBe(false)
        expect(isWechatCoverSourceRequest({})).toBe(false)
    })

    it('裁剪封面只接受 jpeg / png 的 base64 内联图', () => {
        expect(isWechatArticleCoverRequest({ id: ARTICLE_ID, dataUrl: 'data:image/jpeg;base64,AAAA' })).toBe(true)
        expect(isWechatArticleCoverRequest({ id: ARTICLE_ID, dataUrl: 'data:image/png;base64,AAAA' })).toBe(true)
        expect(isWechatArticleCoverRequest({ id: ARTICLE_ID, dataUrl: 'data:image/webp;base64,AAAA' })).toBe(false)
        expect(isWechatArticleCoverRequest({ id: ARTICLE_ID, dataUrl: 'https://example.com/a.png' })).toBe(false)
        expect(isWechatArticleCoverRequest({ id: 'bad id', dataUrl: 'data:image/jpeg;base64,AAAA' })).toBe(false)
        expect(isWechatArticleCoverRequest(null)).toBe(false)
    })

    it('导入只接受 note 与 press 两个来源', () => {
        expect(isWechatArticleImportRequest({ newsId: NEWS_ID, sourceKind: 'note' })).toBe(true)
        expect(isWechatArticleImportRequest({ newsId: NEWS_ID, sourceKind: 'press' })).toBe(true)
        expect(isWechatArticleImportRequest({ newsId: NEWS_ID, sourceKind: 'manual' })).toBe(false)
        expect(isWechatArticleImportRequest({ newsId: NEWS_ID })).toBe(false)
    })
})

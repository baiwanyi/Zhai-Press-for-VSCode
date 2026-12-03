/**
 * 图文文档纯函数的单元测试：覆盖目录时间戳、文章位序号、文件名规则与标题正文的拼装拆解。
 * 只测不落盘的部分——读写文件依赖宿主 workspace.fs，由集成验证覆盖。
 * 关键约束：文章位序号是显示顺序的唯一真相源，因此断言集中在「序号如何变成文件名前缀」
 * 与「文件名如何还原序号」两处，避免只验证快乐路径。
 */
import { describe, expect, it } from 'vitest'
import {
    buildWechatArticleContent,
    buildWechatDefaultArticleTitle,
    buildWechatDocFileName,
    buildWechatNewsStamp,
    nextWechatArticleSlot,
    parseWechatArticleContent,
    readWechatDocSlot,
    readWechatSlotLabel,
    stripLeadingHeading,
    WECHAT_ARTICLE_SLOT_COUNT,
} from '../src/modules/wechat/newsDocument'

describe('buildWechatNewsStamp', () => {
    it('按年月日-时分拼成三段定宽字符串', () => {
        expect(buildWechatNewsStamp(new Date(2026, 10, 2, 15, 30))).toBe('20261102-1530')
    })

    it('月日时分补零，保证目录名可按字典序排序', () => {
        expect(buildWechatNewsStamp(new Date(2026, 0, 2, 3, 4))).toBe('20260102-0304')
    })
})

describe('readWechatSlotLabel', () => {
    it('两位数补零，超过 99 自然扩展', () => {
        expect(readWechatSlotLabel(1)).toBe('01')
        expect(readWechatSlotLabel(8)).toBe('08')
        expect(readWechatSlotLabel(100)).toBe('100')
    })
})

describe('buildWechatDefaultArticleTitle', () => {
    it('空文章位标题为「未命名文章N」，N 为文章位序号且不含空格', () => {
        expect(buildWechatDefaultArticleTitle(1)).toBe('未命名文章1')
        expect(buildWechatDefaultArticleTitle(8)).toBe('未命名文章8')
    })
})

describe('buildWechatDocFileName', () => {
    it('文件名 = 序号-h1标题.md', () => {
        expect(buildWechatDocFileName(1, '秋天的第一杯茶')).toBe('01-秋天的第一杯茶.md')
        expect(buildWechatDocFileName(8, '发布后的数据复盘')).toBe('08-发布后的数据复盘.md')
    })

    it('非法字符被替换并折叠空白', () => {
        expect(buildWechatDocFileName(2, '标题/含:冒号')).toBe('02-标题 含 冒号.md')
    })

    it('标题重名不做顺延：唯一性由序号前缀保证', () => {
        expect(buildWechatDocFileName(1, '同名')).toBe('01-同名.md')
        expect(buildWechatDocFileName(2, '同名')).toBe('02-同名.md')
    })
})

describe('readWechatDocSlot', () => {
    it('从文件名还原文章位序号', () => {
        expect(readWechatDocSlot('01-如何设计云开发服务器.md')).toBe(1)
        expect(readWechatDocSlot('08-复盘.md')).toBe(8)
    })

    it('超出 01~08、无序号前缀或非文章位文件返回 null', () => {
        expect(readWechatDocSlot('09-越界.md')).toBeNull()
        expect(readWechatDocSlot('封面.md')).toBeNull()
        expect(readWechatDocSlot('100-三位序号.md')).toBeNull()
    })

    it('文章位上限为 8', () => {
        expect(WECHAT_ARTICLE_SLOT_COUNT).toBe(8)
    })
})

describe('nextWechatArticleSlot', () => {
    it('没有文章时从第 1 位开始', () => {
        expect(nextWechatArticleSlot([])).toBe(1)
    })

    it('取最大序号 + 1，与数组顺序无关', () => {
        expect(nextWechatArticleSlot([1])).toBe(2)
        expect(nextWechatArticleSlot([3, 1, 2])).toBe(4)
    })
})

describe('buildWechatArticleContent', () => {
    it('文件以一级标题开头，正文接在空行之后，不写 frontmatter', () => {
        expect(buildWechatArticleContent('秋天的第一杯茶', '正文第一段')).toBe('# 秋天的第一杯茶\n\n正文第一段\n')
    })

    it('正文为空时只留标题行', () => {
        expect(buildWechatArticleContent('未命名文章1', '   ')).toBe('# 未命名文章1\n')
    })

    it('正文首尾空白被裁掉，避免重复保存后换行越积越多', () => {
        expect(buildWechatArticleContent('标题', '\n\n正文\n\n')).toBe('# 标题\n\n正文\n')
    })
})

describe('parseWechatArticleContent', () => {
    it('标题取首个一级标题，正文剥掉标题行', () => {
        expect(parseWechatArticleContent('# 标题\n\n第一段\n第二段\n')).toEqual({
            title: '标题',
            body: '第一段\n第二段',
        })
    })

    it('正文中间的标题保留', () => {
        expect(parseWechatArticleContent('# 标题\n\n## 小标题\n\n正文')).toEqual({
            title: '标题',
            body: '## 小标题\n\n正文',
        })
    })

    it('不做 frontmatter 兼容：元数据块按普通正文处理，没有一级标题时取正文前 20 字', () => {
        expect(parseWechatArticleContent('---\ntitle: 旧标题\n---\n\n正文\n')).toEqual({
            title: '--- title: 旧标题 --- 正',
            body: '---\ntitle: 旧标题\n---\n\n正文',
        })
    })

    it('没有一级标题时取正文前 20 字，超过部分截断', () => {
        expect(parseWechatArticleContent('一二三四五六七八九十一二三四五六七八九十剩余正文')).toEqual({
            title: '一二三四五六七八九十一二三四五六七八九十',
            body: '一二三四五六七八九十一二三四五六七八九十剩余正文',
        })
    })

    it('正文只有短句时直接作为标题', () => {
        expect(parseWechatArticleContent('只有正文')).toEqual({ title: '只有正文', body: '只有正文' })
    })
})

describe('stripLeadingHeading', () => {
    it('只剥正文最前的一级标题', () => {
        expect(stripLeadingHeading('\n# 标题\n\n正文')).toBe('正文')
        expect(stripLeadingHeading('正文\n\n# 后面的标题')).toBe('正文\n\n# 后面的标题')
    })
})

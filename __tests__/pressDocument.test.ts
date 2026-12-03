/**
 * 作品文档解析用例：验证 README、分组设定、角色设定与大纲 Markdown 能还原成工作台视图模型。
 * 复用约定：样本采用当前格式（`## 角色名` + 三级分组 + 四级字段、`### 字段` 承载设定）。
 * 关键约束：断言覆盖字段映射与容错两条线——标题字段优先，空文档与缺卷标题都不得抛错。
 */
import { describe, expect, it } from 'vitest'
import { parseProjectWorkspace } from '../src/shared/markdown/format/pressDocument'
import { buildProjectDocuments } from '../src/shared/markdown/format/project'

/** 设定分组文档留空：字段按空处理；条目文档留空即没有资料条目 */
const EMPTY_SETTING_SECTIONS = { world: '', power: '', faction: '', place: '', item: '' }

describe('parseProjectWorkspace', () => {
    it('README 没有一级标题时取正文前 20 字作为作品标题', () => {
        const readme = '这是一个没有一级标题的作品说明文档，正文从这里开始。'

        const parsed = parseProjectWorkspace(
            { readme, setting: '', characters: '', outline: '' },
            { world: '', power: '', faction: '', place: '', item: '' },
            '兜底作品名',
        )

        expect(parsed.setting.title).toBe(readme.slice(0, 20))
    })

    it('标题承载的新格式：设定字段、角色分组与条目字段都能还原', () => {
        const readme = `# 长夜行

## 作品设定

### 目标读者
女频

### 题材
仙侠

### 目标字数
600000

### 笔名
青梧

### 章节字数
3200

### 时间
古代

### 结局
开放

### 一句话简介
她替人补命，也替自己补了一笔旧债。

### 作品简介
补命者以他人余寿换命，代价记在自己的命数上。

### 禁写项
血腥细节、政治隐喻
`
        const characters = `# 角色设定

> 每个角色以二级标题起条。

## 沈青梧

### 身份档案

#### id
12345678

#### 姓名
沈青梧

#### 分类
protagonist

#### 性别
female

#### 年龄
二十四

#### 身高
一米六五

#### 体型
纤细

### 外貌形象

#### 外貌标签
素衣、腕上缠红线

#### 外貌
眉眼清淡，说话时习惯垂眼。

#### 封面
20261001120000ABCD12

### 性格与能力

#### 特质
隐忍、护短

#### 口头禅
这笔账记我名下。

#### 能力
替人补命

### 背景与关系

#### 背景
幼年被命簿选中。

#### 关系
与守簿人亦师亦敌。
`
        const parsed = parseProjectWorkspace(
            { readme, setting: '', characters, outline: '' },
            {
                world: `# 世界观

## 提取设定

### 世界观总述
命簿定人寿数，补命者可改写一笔。

### 核心概念
命簿：记载凡人寿数的册子；补命：以他人余寿换回一条命
`,
                power: `# 金手指

## 提取设定

### 类型
补命术

### 能力
能看见他人的剩余寿数

### 代价
每改一笔折自己的寿

### 限制
只能改与自己有因果的人

### 升级体系
先改一笔，再改一卷，最后能改命簿本身
`,
                faction: `# 势力

## 守簿人

### id
87654321

### 关联人物
沈青梧

### 封面
20261001120002IJKL56

### 描述
守着命簿的旧人。

又一代的代价在这里结算。
`,
                place: '',
                item: '',
            },
            '未命名',
        )

        expect(parsed.setting).toMatchObject({
            title: '长夜行',
            audience: '女频',
            penName: '青梧',
            genres: ['仙侠'],
            wordGoal: 600000,
            chapterWordGoal: 3200,
            period: '古代',
            ending: '开放',
            logline: '她替人补命，也替自己补了一笔旧债。',
            summary: '补命者以他人余寿换命，代价记在自己的命数上。',
            banned: ['血腥细节', '政治隐喻'],
            worldview: '命簿定人寿数，补命者可改写一笔。',
            goldenFingerType: '补命术',
            goldenFingerCost: '每改一笔折自己的寿',
            goldenFingerLimit: '只能改与自己有因果的人',
            goldenFingerUpgrade: '先改一笔，再改一卷，最后能改命簿本身',
        })
        expect(parsed.setting.concepts).toContain('命簿：')

        const [character] = parsed.characters
        expect(character).toMatchObject({
            id: '12345678',
            name: '沈青梧',
            role: 'protagonist',
            gender: 'female',
            age: '二十四',
            height: '一米六五',
            bodyType: 'slim',
            appearanceTags: ['素衣', '腕上缠红线'],
            appearance: '眉眼清淡，说话时习惯垂眼。',
            traits: ['隐忍', '护短'],
            catchphrase: '这笔账记我名下。',
            ability: '替人补命',
            background: '幼年被命簿选中。',
            relation: '与守簿人亦师亦敌。',
            coverPortraitId: '20261001120000ABCD12',
        })

        const [faction] = parsed.lore
        expect(faction).toMatchObject({
            id: '87654321',
            kind: 'faction',
            name: '守簿人',
            description: '守着命簿的旧人。\n\n又一代的代价在这里结算。',
            coverImageId: '20261001120002IJKL56',
        })
        expect(faction?.memberIds).toEqual(['12345678'])
    })
})

describe('新建作品的大纲骨架', () => {
    it('自带一卷一章，打开卷纲与章纲即可编辑', () => {
        const documents = buildProjectDocuments('剑来', '男频')
        const outline = documents.find((item) => item.relativePath === '大纲.md')?.content ?? ''
        const parsed = parseProjectWorkspace(
            { readme: '', setting: '', characters: '', outline },
            EMPTY_SETTING_SECTIONS,
            '剑来',
        )

        // 骨架已升级为三阶段转折（projectFactory.ts 的「激励事件 / 中点 / 高潮」）
        expect(parsed.plan.acts.map((act) => act.name)).toEqual(['激励事件', '中点', '高潮'])
        expect(parsed.volumes).toHaveLength(1)
        const volume = parsed.volumes[0]
        expect(volume).toMatchObject({ name: '默认卷', expectedChapters: 1 })
        expect(volume?.coreEvent).toContain('本卷核心事件')
        expect(volume?.mainPlot).toHaveLength(1)
        const chapter = volume?.chapters[0]
        expect(chapter).toMatchObject({
            order: 1,
            title: '未命名章节',
            hook: 'suspense',
            pacing: 'setup',
            tension: 3,
        })
        expect(chapter?.summary).toContain('本章梗概')
        expect(chapter?.beats.map((beat) => beat.text)).toEqual([
            '主角因「开端」被卷入新的阻碍',
            '推进过程中暴露一条新线索',
        ])
    })
})

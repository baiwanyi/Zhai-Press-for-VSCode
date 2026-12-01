/**
 * 模块跳转请求的收窄测试：覆盖 module 与可选 section 的形态校验。
 * 纯函数测试，不触达宿主与界面；分区是否真正可用由前端 isWorkflowSection 负责。
 * 关键约束：section 只做形态校验（小写字母数字与连字符），因此这里断言的正是「哪些字符串会被放行」。
 */
import { describe, expect, it } from 'vitest'
import { isOpenWorkflowRequest } from '../src/shared/types/workflow'

describe('isOpenWorkflowRequest', () => {
    it('只带模块键时通过', () => {
        expect(isOpenWorkflowRequest({ module: 'wechat' })).toBe(true)
        expect(isOpenWorkflowRequest({ module: 'press' })).toBe(true)
    })

    it('带合法分区时通过', () => {
        expect(isOpenWorkflowRequest({ module: 'wechat', section: 'account' })).toBe(true)
        expect(isOpenWorkflowRequest({ module: 'press', section: 'outline' })).toBe(true)
    })

    it('分区形态不符时拒绝', () => {
        expect(isOpenWorkflowRequest({ module: 'wechat', section: 'Account' })).toBe(false)
        expect(isOpenWorkflowRequest({ module: 'wechat', section: 'wechat/account' })).toBe(false)
        expect(isOpenWorkflowRequest({ module: 'wechat', section: 1 })).toBe(false)
        expect(isOpenWorkflowRequest({ module: 'wechat', section: null })).toBe(false)
    })

    it('模块键缺失或形态不符时拒绝', () => {
        expect(isOpenWorkflowRequest({})).toBe(false)
        expect(isOpenWorkflowRequest({ module: '' })).toBe(false)
        expect(isOpenWorkflowRequest({ module: 'Wechat' })).toBe(false)
        expect(isOpenWorkflowRequest(null)).toBe(false)
        expect(isOpenWorkflowRequest('wechat')).toBe(false)
    })
})

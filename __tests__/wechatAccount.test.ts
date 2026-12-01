/**
 * 公众号账号契约的单元测试：覆盖名称规整、类型回落、请求收窄与错误归一。
 * 纯函数测试，不触网、不落库；账号服务与平台同步依赖宿主与 fetch，留待同步链路以桩补齐。
 * 断言集中在「哪些输入被拒绝」与「提示是否可执行」两处，避免只验证快乐路径。
 */
import { describe, expect, it } from 'vitest'
import { describeWechatError, NETWORK_ERROR_CODE } from '../src/modules/wechat/client'
import {
    isCreateWechatAccountRequest,
    isSaveWechatAccountCredentialsRequest,
    isSelectWechatAccountRequest,
    isUpdateWechatAccountRequest,
    isWechatAccountId,
    isWechatAccountSyncRequest,
    readWechatAccountName,
    readWechatAccountType,
    WECHAT_ACCOUNT_NAME_MAX,
} from '../src/shared/types/wechat'

/** 合法 AppID：形态收窄只要求字母数字与下划线，长度 6~64 */
const APP_ID = 'wx1234567890abcdef'

/** 合法 AppSecret：16~64 位字母数字 */
const APP_SECRET = 'abcdefghijklmnop1234'

describe('readWechatAccountName', () => {
    it('折叠连续空白并去掉首尾空格', () => {
        expect(readWechatAccountName('  宅写作   笔记  ')).toBe('宅写作 笔记')
    })

    it('超长名称截断到上限', () => {
        const long = 'a'.repeat(WECHAT_ACCOUNT_NAME_MAX + 10)
        expect(readWechatAccountName(long)).toHaveLength(WECHAT_ACCOUNT_NAME_MAX)
    })

    it('非字符串与全空白都返回空串，由调用方判定非法', () => {
        expect(readWechatAccountName(undefined)).toBe('')
        expect(readWechatAccountName('   ')).toBe('')
    })
})

describe('readWechatAccountType', () => {
    it('service 原样保留，其余一律回落订阅号', () => {
        expect(readWechatAccountType('service')).toBe('service')
        expect(readWechatAccountType('subscription')).toBe('subscription')
        expect(readWechatAccountType('unknown')).toBe('subscription')
        expect(readWechatAccountType(undefined)).toBe('subscription')
    })
})

describe('isWechatAccountId', () => {
    it('接受本地生成的短 id', () => {
        expect(isWechatAccountId('acc-1a2b3c4d5e')).toBe(true)
    })

    it('拒绝大写、路径片段与超长输入', () => {
        expect(isWechatAccountId('ACC-1')).toBe(false)
        expect(isWechatAccountId('acc/../etc')).toBe(false)
        expect(isWechatAccountId('a'.repeat(65))).toBe(false)
        expect(isWechatAccountId(null)).toBe(false)
    })
})

describe('isCreateWechatAccountRequest', () => {
    it('只填账号设置即可通过，凭据不在创建请求里', () => {
        expect(isCreateWechatAccountRequest({ name: '宅写作' })).toBe(true)
        expect(isCreateWechatAccountRequest({ name: '宅写作', accountType: 'service', defaultAuthor: '林小满' })).toBe(
            true,
        )
    })

    it('名称空白或可选字段类型不符时拒绝', () => {
        expect(isCreateWechatAccountRequest({ name: '  ' })).toBe(false)
        expect(isCreateWechatAccountRequest({})).toBe(false)
        expect(isCreateWechatAccountRequest({ name: '宅写作', defaultAuthor: 1 })).toBe(false)
        expect(isCreateWechatAccountRequest({ name: '宅写作', accountType: true })).toBe(false)
    })
})

describe('isUpdateWechatAccountRequest', () => {
    it('只改资料时通过，未带凭据字段', () => {
        expect(isUpdateWechatAccountRequest({ id: 'acc-1', name: '宅写作' })).toBe(true)
        expect(isUpdateWechatAccountRequest({ id: 'acc-1', name: '宅写作', defaultAuthor: '' })).toBe(true)
    })

    it('id 不合法或名称空白时拒绝', () => {
        expect(isUpdateWechatAccountRequest({ id: 'ACC-1', name: '宅写作' })).toBe(false)
        expect(isUpdateWechatAccountRequest({ id: 'acc-1', name: ' ' })).toBe(false)
    })
})

describe('isSaveWechatAccountCredentialsRequest', () => {
    it('只需合法 AppID：客户端不采集密钥', () => {
        expect(isSaveWechatAccountCredentialsRequest({ id: 'acc-1', appId: APP_ID })).toBe(true)
        expect(isSaveWechatAccountCredentialsRequest({ id: 'acc-1', appId: APP_ID, appSecret: APP_SECRET })).toBe(true)
    })

    it('AppID 形态不符或缺 id 时拒绝', () => {
        expect(isSaveWechatAccountCredentialsRequest({ id: 'acc-1', appId: 'a/b' })).toBe(false)
        expect(isSaveWechatAccountCredentialsRequest({ appId: APP_ID })).toBe(false)
    })
})

describe('isWechatAccountSyncRequest', () => {
    it('只接受合法账号 id', () => {
        expect(isWechatAccountSyncRequest({ id: 'acc-1' })).toBe(true)
        expect(isWechatAccountSyncRequest({ id: 'ACC-1' })).toBe(false)
        expect(isWechatAccountSyncRequest({})).toBe(false)
    })
})

describe('isSelectWechatAccountRequest', () => {
    it('null 表示清除选择，合法 id 表示切换', () => {
        expect(isSelectWechatAccountRequest({ id: null })).toBe(true)
        expect(isSelectWechatAccountRequest({ id: 'acc-1' })).toBe(true)
        expect(isSelectWechatAccountRequest({})).toBe(false)
    })
})

describe('describeWechatError', () => {
    it('40164 给出 IP 白名单指引', () => {
        const hint = describeWechatError(40164)
        expect(hint.status).toBe('error')
        expect(hint.hint).toContain('白名单')
    })

    it('额度与权限错误归一为 limited', () => {
        expect(describeWechatError(45009).status).toBe('limited')
        expect(describeWechatError(48001).status).toBe('limited')
    })

    it('云端凭据失效类错误提示运维在平台侧处理，不引导用户填密钥', () => {
        expect(describeWechatError(40001).status).toBe('error')
        expect(describeWechatError(40001).hint).toContain('云端')
        expect(describeWechatError(40125).status).toBe('error')
        expect(describeWechatError(40125).hint).toContain('平台侧')
    })

    it('账号别名无效时提示核对 AppID 与云端登记', () => {
        const hint = describeWechatError(40013)
        expect(hint.status).toBe('error')
        expect(hint.hint).toContain('账号别名')
    })

    it('未登记错误码回落到通用提示', () => {
        expect(describeWechatError(99999).hint).toContain('账号别名')
        expect(describeWechatError(42001).hint).toContain('账号别名')
    })

    it('网络错误码与服务端错误码分开表达', () => {
        expect(NETWORK_ERROR_CODE).toBe(0)
        expect(describeWechatError(NETWORK_ERROR_CODE).hint).toContain('账号别名')
    })
})

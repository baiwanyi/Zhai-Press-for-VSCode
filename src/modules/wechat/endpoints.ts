/**
 * 公众号动作总表：常量值即云端动作名（4.1 命名规则），上层只 import 常量并直接传给调用层。
 * 复用约定：动作名与云端 `actions.ts` 的动作表一一对应，新增接口只在两端各加一行；
 * 常量名保持不变，业务 Service 不必改动，切换传输方式时只改本文件的值。
 * 关键约束：**不再有开放平台基址**——所有请求经云开发服务器转发，客户端不应出现 api.weixin.qq.com；
 * 常量值必须是动作表内的枚举名，拼错会在云端 404 `ACTION_UNKNOWN`，因此不得手写字符串。
 */

/** 公众号后台基址：仅用于打开固定管理页 */
export const WECHAT_MP_ORIGIN = 'https://mp.weixin.qq.com'

/** 基础网络通信动作：健康检测与官方 IP 列表 */
export const BASE_CALLBACK_CHECK_ENDPOINT = 'base.callbackcheck'
export const BASE_API_DOMAIN_IP_ENDPOINT = 'base.getapidomainip'
export const BASE_CALLBACK_IP_ENDPOINT = 'base.getcallbackip'

/** 菜单动作 */
export const MENU_GET_ENDPOINT = 'menu.get'
export const MENU_CREATE_ENDPOINT = 'menu.create'
export const MENU_DELETE_ENDPOINT = 'menu.delete'

/** 粉丝与标签动作 */
export const USER_GET_ENDPOINT = 'user.get'
export const USER_INFO_BATCH_ENDPOINT = 'user.info.batchget'
export const USER_INFO_UPDATEREMARK_ENDPOINT = 'user.info.updateremark'
export const TAGS_GET_ENDPOINT = 'tag.list'
export const TAGS_CREATE_ENDPOINT = 'tag.create'
export const TAGS_UPDATE_ENDPOINT = 'tag.update'
export const TAGS_DELETE_ENDPOINT = 'tag.delete'
export const TAGS_MEMBERS_TAGGING_ENDPOINT = 'tag.members.tag'
export const TAGS_MEMBERS_UNTAGGING_ENDPOINT = 'tag.members.untag'
export const TAGS_MEMBERS_BLACKLIST_ENDPOINT = 'tag.members.blacklist'
export const TAGS_MEMBERS_UNBLACKLIST_ENDPOINT = 'tag.members.unblacklist'
export const TAGS_MEMBERS_GET_BLACKLIST_ENDPOINT = 'tag.members.getblacklist'

/** 数据统计动作：按用户、图文、消息与接口四类分组 */
export const USERS_SUMMARY_ENDPOINT = 'datacube.getusersummary'
export const USERS_CUMULATE_ENDPOINT = 'datacube.getusercumulate'
export const ARTICLE_SUMMARY_ENDPOINT = 'datacube.getarticlesummary'
export const USER_READ_HOUR_ENDPOINT = 'datacube.getuserreadhour'
export const USER_SHARE_HOUR_ENDPOINT = 'datacube.getusersharehour'
export const USER_READ_ENDPOINT = 'datacube.getuserread'
export const USER_SHARE_ENDPOINT = 'datacube.getusershare'
export const ARTICLE_TOTAL_ENDPOINT = 'datacube.getarticletotal'
export const BIZ_SUMMARY_ENDPOINT = 'datacube.getbizsummary'
export const ARTICLE_READ_ENDPOINT = 'datacube.getarticleread'
export const ARTICLE_SHARE_ENDPOINT = 'datacube.getarticleshare'
export const ARTICLE_TOTAL_DETAIL_ENDPOINT = 'datacube.getarticletotaldetail'
export const UPSTREAM_MSG_ENDPOINT = 'datacube.getupstreammsg'
export const UPSTREAM_MSG_HOUR_ENDPOINT = 'datacube.getupstreammsghour'
export const UPSTREAM_MSG_WEEK_ENDPOINT = 'datacube.getupstreammsgweek'
export const UPSTREAM_MSG_MONTH_ENDPOINT = 'datacube.getupstreammsgmonth'
export const UPSTREAM_MSG_DIST_ENDPOINT = 'datacube.getupstreammsgdist'
export const UPSTREAM_MSG_DIST_WEEK_ENDPOINT = 'datacube.getupstreammsgdistweek'
export const UPSTREAM_MSG_DIST_MONTH_ENDPOINT = 'datacube.getupstreammsgdistmonth'
export const INTERFACE_SUMMARY_ENDPOINT = 'datacube.getinterfacesummary'
export const INTERFACE_SUMMARY_HOUR_ENDPOINT = 'datacube.getinterfacesummaryhour'

/** 素材动作 */
export const MATERIAL_ENDPOINT = 'material.add_material'
export const MATERIAL_DELETE_ENDPOINT = 'material.del_material'
export const MATERIAL_GET_ENDPOINT = 'material.get_material'

/** 草稿与发布动作 */
export const DRAFT_ADD_ENDPOINT = 'draft.add'
export const DRAFT_UPDATE_ENDPOINT = 'draft.update'
export const DRAFT_BATCHGET_ENDPOINT = 'draft.batchget'
export const FREEPUBLISH_SUBMIT_ENDPOINT = 'freepublish.submit'
export const FREEPUBLISH_GET_ENDPOINT = 'freepublish.get'

/** 留言动作：回复的新增与删除是两个独立接口，修改回复须先删后加 */
export const COMMENT_LIST_ENDPOINT = 'comment.list'
export const COMMENT_OPEN_ENDPOINT = 'comment.open'
export const COMMENT_CLOSE_ENDPOINT = 'comment.close'
export const COMMENT_REPLY_ENDPOINT = 'comment.reply.add'
export const COMMENT_REPLY_DELETE_ENDPOINT = 'comment.reply.delete'
export const COMMENT_MARK_ENDPOINT = 'comment.markelect'
export const COMMENT_UNMARK_ENDPOINT = 'comment.unmarkelect'
export const COMMENT_DELETE_ENDPOINT = 'comment.delete'

/** 关注二维码动作：创建票据与按票据取图 */
export const QRCODE_CREATE_ENDPOINT = 'qrcode.create'
export const QRCODE_SHOW_ENDPOINT = 'showqrcode'

/** 公众号后台地址：只用于打开固定管理页，不接受外部传入任意地址 */
export const WECHAT_MP_URL = `${WECHAT_MP_ORIGIN}/`

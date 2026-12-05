/**
 * 云服务公开配置。
 *
 * 这三个值来自 WorkBuddy 云服务激活结果，属于「可以随前端一起发布」的公开信息：
 * `publishableKey` 只标识应用、本身不带任何权限，服务端还会做 Origin 精确匹配。
 *
 * 注意：不要在这里放任何应用密钥、环境 ID 或服务端凭据。长生命周期的 key
 * 一旦进前端就等于公开，正确做法是永远不放。
 */
export const cloudConfig = {
  endpoint: 'https://elevenapp.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_oY4K60OWl3fp8ICGWtZ66T_aD842Og6jCXRJVzi2HQCrzBvP6utY0Q3',
} as const

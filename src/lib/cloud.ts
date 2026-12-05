import { createWorkBuddyCloud } from '@tencent-ai/workbuddy-cloud-sdk'
import { cloudConfig } from './cloud-config'
import type { Database } from './database.types'

/**
 * 全局唯一的云服务客户端。
 *
 * Auth / Database / Storage / LLM 共用这一个实例：登录后请求层会自动带上会话，
 * 业务代码不需要手动传 token 或 owner_id。不要创建第二个客户端。
 *
 * 初始化必须同时给 endpoint 和 publishableKey，二者只能来自 cloud-config.ts。
 * 省略 endpoint 会落到「同源回退」，在 Tauri / 移动端必然失败。
 */
export const cloud = createWorkBuddyCloud<Database>({
  endpoint: cloudConfig.endpoint,
  oauthRelayBaseUrl: cloudConfig.oauthRelayBaseUrl,
  publishableKey: cloudConfig.publishableKey,
})

type AnyError = { code?: string | null; kind?: string | null; message?: string } | null

/**
 * 把云服务错误压成一句人话。
 * 分支看稳定的 code / kind，不看 message 文本——文本会随服务端改动漂移。
 */
export function describeCloudError(error: AnyError): string {
  if (!error) return '未知错误'
  const code = error.code ?? ''
  const message = error.message ?? ''

  if (error.kind === 'unauthenticated' || code.startsWith('auth_')) {
    return '登录状态已失效，请重新登录'
  }
  if (code.startsWith('quota_')) {
    return code === 'quota_rate_limited' ? '调用过于频繁，请稍后再试' : 'AI 额度已用完'
  }
  if (code === 'gateway_stream_interrupted') {
    return '网络中断，识别结果不完整，可以重试一次'
  }
  if (code.startsWith('request_')) {
    return message || '请求参数不被接受'
  }
  if (code.startsWith('gateway_') || code.startsWith('model_')) {
    return '模型服务暂时不可用，请稍后重试'
  }
  if (error.kind === 'network' || error.kind === 'backend-unavailable') {
    return '网络不可用，请检查连接'
  }
  return message || '操作失败'
}

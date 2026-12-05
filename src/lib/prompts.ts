import { cloud, describeCloudError } from './cloud'

/**
 * 提示词中心。
 *
 * 提示词属于「应用配置」，不是用户数据：调整它不需要发版，也不该散落在各个
 * feature 的模块常量里。落点在云表 `prompts`，客户端只读。
 *
 * 三级取值，按优先级：
 *   1. 云端 active 版本（version 最大的那条）
 *   2. localStorage 缓存（上次成功拉取的结果，断网/未登录时仍可用）
 *   3. 代码内置兜底（BUILTIN，保证首次冷启动、云端故障时识别不中断）
 *
 * 为什么不是 Rust 侧常量：提示词要频繁调，走安装包意味着每次改一句都得重新
 * 出包、重装。桌面和 Android 共用同一份 TS，云端一处生效两端同步。
 */

const TABLE = 'prompts' as const
/** 一次会话内 5 分钟重新拉一次：改提示词后最迟 5 分钟生效，又不会每次识别都请求 */
const MEMORY_TTL = 5 * 60 * 1000
const STORAGE_PREFIX = 'elevenapp.prompt.'

export type PromptKey = 'scan.handwriting'

export interface ResolvedPrompt {
  key: string
  /** 云端版本号；走内置兜底时为 0 */
  version: number
  system: string
  user: string
  temperature: number
  responseFormat: 'json_object' | 'text'
  source: 'cloud' | 'cache' | 'builtin'
}

/**
 * 内置兜底。
 *
 * 与云端 active 版本保持同一份内容（当前 v2）。云端不可用且没有缓存时用它，
 * 所以这里必须是「能独立跑通」的完整提示词，不能是片段。云端调优后这里可以
 * 稍滞后，它只负责兜底下限，不必逐版同步。
 */
const BUILTIN: Record<PromptKey, ResolvedPrompt> = {
  'scan.handwriting': {
    key: 'scan.handwriting',
    version: 0,
    source: 'builtin',
    temperature: 0.2,
    responseFormat: 'json_object',
    system: `你是手写笔记数字化助手。用户给你一张手写笔记的照片，你要把它完整、忠实地转成结构化电子版。

必须遵守：
1. 只转录，不创作。不要补充纸上没有的知识点，不要写导语或总结。
2. 保留原有层级：缩进、编号（1. / ① / -）、箭头、圈框、分组关系都要还原。
3. 修正明显的笔误和潦草字，但不得改变原意。实在无法辨认的字用 [?] 占位，不要猜测。
4. 划掉的内容丢弃；旁批、补充说明保留为对应节点的子节点。
5. 纸上有标题就用原标题；没有就根据内容概括一个不超过 12 字的标题。
6. 纸上画了表格就用 markdown 表格还原，表头和合计行照抄，不要改写成列表。
7. markdown 用 # / ## / - / **加粗** 表达结构，不要用代码块包裹全文。
8. outline 是这份笔记的思维导图：根节点等于标题，children 是分支，最多 4 层，单个节点不超过 20 字。

只输出一个 JSON 对象，不要任何解释、不要代码块标记。格式：
{"title":"标题","markdown":"正文","outline":{"text":"根节点","children":[{"text":"分支","children":[]}]},"warnings":["无法辨认的内容"]}`,
    user: '请把这张手写笔记转成结构化电子版，按约定的 JSON 格式输出。',
  },
}

const memory = new Map<string, { value: ResolvedPrompt; at: number }>()
const inFlight = new Map<string, Promise<ResolvedPrompt>>()

function clampTemperature(value: unknown, fallback: number): number {
  const num = typeof value === 'string' ? Number.parseFloat(value) : Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(2, Math.max(0, num))
}

function normalizeFormat(value: unknown, fallback: 'json_object' | 'text'): 'json_object' | 'text' {
  return value === 'text' ? 'text' : value === 'json_object' ? 'json_object' : fallback
}

/** 缓存只放可序列化的业务字段，不放 source/at 这类运行时状态 */
function readCache(key: PromptKey): ResolvedPrompt | null {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ResolvedPrompt>
    if (typeof parsed.system !== 'string' || !parsed.system.trim()) return null
    const builtin = BUILTIN[key]
    return {
      key,
      version: typeof parsed.version === 'number' ? parsed.version : 0,
      system: parsed.system,
      user: typeof parsed.user === 'string' && parsed.user.trim() ? parsed.user : builtin.user,
      temperature: clampTemperature(parsed.temperature, builtin.temperature),
      responseFormat: normalizeFormat(parsed.responseFormat, builtin.responseFormat),
      source: 'cache',
    }
  } catch {
    return null
  }
}

function writeCache(prompt: ResolvedPrompt) {
  try {
    localStorage.setItem(
      STORAGE_PREFIX + prompt.key,
      JSON.stringify({
        version: prompt.version,
        system: prompt.system,
        user: prompt.user,
        temperature: prompt.temperature,
        responseFormat: prompt.responseFormat,
      }),
    )
  } catch {
    // 存储写满或被禁用：内存缓存还在，不影响本次运行
  }
}

async function fetchRemote(key: PromptKey): Promise<ResolvedPrompt | null> {
  const { data, error } = await cloud.database
    .from(TABLE)
    .select('key, version, system_prompt, user_prompt, temperature, response_format, active')
    .eq('key', key)
    .eq('active', true)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw error
  const row = data as {
    key: string
    version: number
    system_prompt: string
    user_prompt: string
    temperature: string | number
    response_format: string
    active: boolean
  } | null

  if (!row || typeof row.system_prompt !== 'string' || !row.system_prompt.trim()) return null

  return {
    key,
    version: typeof row.version === 'number' ? row.version : 0,
    system: row.system_prompt,
    user: typeof row.user_prompt === 'string' ? row.user_prompt : '',
    temperature: clampTemperature(row.temperature, BUILTIN[key].temperature),
    responseFormat: normalizeFormat(row.response_format, BUILTIN[key].responseFormat),
    source: 'cloud',
  }
}

/**
 * 取一个场景的提示词。**永不抛错**——提示词服务挂掉不该让识别功能瘫痪。
 *
 * 同 key 的并发调用共享同一次请求，避免一个页面并发识别多张图时打出多次查询。
 */
export async function resolvePrompt(key: PromptKey): Promise<ResolvedPrompt> {
  const now = Date.now()
  const hit = memory.get(key)
  if (hit && now - hit.at < MEMORY_TTL) return hit.value

  const pending = inFlight.get(key)
  if (pending) return pending

  const task = (async (): Promise<ResolvedPrompt> => {
    try {
      const remote = await fetchRemote(key)
      if (remote) {
        memory.set(key, { value: remote, at: Date.now() })
        writeCache(remote)
        return remote
      }
      // 云端查不到（表清空了/该 key 下线了）：当成「没配」，退回本地
      console.warn(`[prompts] 云端没有 ${key} 的 active 版本，使用本地兜底`)
    } catch (error) {
      console.warn(`[prompts] 拉取 ${key} 失败：${describeCloudError(error as never)}`)
    }

    const cached = readCache(key)
    if (cached) {
      memory.set(key, { value: cached, at: Date.now() })
      return cached
    }
    return BUILTIN[key]
  })().finally(() => inFlight.delete(key))

  inFlight.set(key, task)
  return task
}

/** 丢弃内存缓存，下次调用重新拉云端。运营改完提示词想让当前会话立刻生效时用 */
export function invalidatePrompt(key: PromptKey) {
  memory.delete(key)
}

import { cloud, describeCloudError } from '../../lib/cloud'
import type { ScanNoteRow } from '../../lib/database.types'
import type { OutlineNode, ScanImage, ScanNote } from '../../types'

const TABLE = 'scan_notes'
/** 签名下载链接默认只有 600 秒，取 3600 秒减少重复签名次数 */
const SIGNED_TTL = 3600

export interface SessionUser {
  id: string
  name?: string
  avatarUrl?: string
}

/** 数据库行（snake_case），只用于本文件内转换 */
type ScanRow = ScanNoteRow

function toMs(value: string | null): number {
  if (!value) return 0
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? 0 : ms
}

function toIso(ms: number): string {
  return new Date(ms).toISOString()
}

/**
 * 数据库里的 outline 是 jsonb，形状不可信：列默认值曾是 `[]`，手工改过的行也可能不是树。
 * 这里做一次形状校验，坏数据退回「只有根节点」，不要让导图渲染时炸掉。
 */
function normalizeRowOutline(value: unknown, title: string): OutlineNode {
  if (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof (value as { text?: unknown }).text === 'string'
  ) {
    return value as OutlineNode
  }
  return { id: 'root', text: title, children: [] }
}

function rowToNote(row: ScanRow): ScanNote {
  return {
    clientId: row.client_id,
    title: row.title,
    markdown: row.markdown,
    outline: normalizeRowOutline(row.outline, row.title),
    rawText: row.raw_text ?? '',
    images: row.images ?? [],
    status: row.status === 'edited' ? 'edited' : 'recognized',
    createdAt: toMs(row.created_at),
    updatedAt: toMs(row.updated_at),
    deletedAt: row.deleted_at ? toMs(row.deleted_at) : null,
  }
}

function noteToRow(note: ScanNote) {
  return {
    client_id: note.clientId,
    title: note.title,
    markdown: note.markdown,
    outline: note.outline,
    raw_text: note.rawText,
    images: note.images,
    status: note.status,
    updated_at: toIso(note.updatedAt),
    deleted_at: note.deletedAt ? toIso(note.deletedAt) : null,
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const { data, error } = await cloud.auth.getSession()
  if (error || !data?.user) return null
  return { id: data.user.id, name: data.user.name, avatarUrl: data.user.avatarUrl }
}

export async function sendLoginCode(phone: string) {
  const result = await cloud.auth.sendOtp({ phone })
  if (result.error) throw new Error(describeCloudError(result.error))
  return result.data
}

export async function verifyLoginCode(params: {
  phone: string
  verificationId: string
  isExistingUser: boolean
  token: string
}) {
  const result = await cloud.auth.verifyOtp(params)
  if (result.error) throw new Error(describeCloudError(result.error))
  return result.data
}

export async function signOut() {
  await cloud.auth.signOut()
}

/** 只取未删除的笔记，按更新时间倒序 */
export async function listScans(): Promise<ScanNote[]> {
  const { data, error } = await cloud.database
    .from(TABLE)
    .select('client_id, title, markdown, outline, raw_text, images, status, created_at, updated_at, deleted_at')
    .is('deleted_at', null)
    .order('updated_at', { ascending: false })
    .limit(200)

  if (error) throw new Error(describeCloudError(error))
  return ((data ?? []) as ScanRow[]).map(rowToNote)
}

/**
 * 保存一份笔记。
 *
 * 不用 upsert：`owner_id` 由数据库默认值填充，客户端拿不到它，
 * 而 ON CONFLICT 需要一个显式的冲突目标。按 client_id 先查后写更直白，
 * 而且能通过 `.select()` 的返回行数发现「RLS 把写入过滤掉了」。
 */
export async function saveScan(note: ScanNote): Promise<void> {
  const row = noteToRow(note)
  const existing = await cloud.database
    .from(TABLE)
    .select('client_id')
    .eq('client_id', note.clientId)
    .maybeSingle()

  if (existing.error) throw new Error(describeCloudError(existing.error))

  if (existing.data) {
    const { data, error } = await cloud.database
      .from(TABLE)
      .update(row)
      .eq('client_id', note.clientId)
      .select('client_id')
    if (error) throw new Error(describeCloudError(error))
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('这条笔记不属于当前账号，或已被删除')
    }
    return
  }

  const { error } = await cloud.database.from(TABLE).insert(row).select('client_id')
  if (error) throw new Error(describeCloudError(error))
}

/** 软删除：多端同步需要墓碑记录，直接删行会让另一端的本地副本复活 */
export async function softDeleteScan(note: ScanNote): Promise<void> {
  await saveScan({ ...note, deletedAt: Date.now(), updatedAt: Date.now() })
}

/**
 * 上传原图。路径必须是 `users/<uid>/...`，否则 SDK 会在发请求前就抛出路径错误。
 */
export async function uploadScanImage(blob: Blob, userId: string, fileName: string): Promise<ScanImage> {
  const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : 'jpg'
  const safeExt = ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(ext) ? ext : 'jpg'
  const path = cloud.storage.userPath(userId, `scans/${crypto.randomUUID()}.${safeExt}`)

  const result = await cloud.storage.upload(path, blob, {
    contentType: blob.type || 'image/jpeg',
    upsert: false,
  })
  if (result.error) throw new Error(describeCloudError(result.error))

  return { key: path, name: fileName, size: blob.size }
}

/** 批量签名，避免列表里每张图各发一次请求 */
export async function signedImageUrls(keys: string[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(keys.filter(Boolean)))
  if (unique.length === 0) return {}

  const result = await cloud.storage.createSignedUrls(unique, SIGNED_TTL)
  if (result.error) return {}

  const map: Record<string, string> = {}
  const items = (result.data ?? []) as Array<{ path: string; signedUrl?: string; url?: string }>
  for (const item of items) {
    const url = item.signedUrl ?? item.url
    if (item.path && url) map[item.path] = url
  }
  return map
}

/** 单个对象签名，详情面板用 */
export async function signedImageUrl(key: string): Promise<string | null> {
  const map = await signedImageUrls([key])
  return map[key] ?? null
}

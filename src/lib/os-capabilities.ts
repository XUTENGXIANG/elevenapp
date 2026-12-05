import { invoke } from '@tauri-apps/api/core'

/** Rust `get_os_capabilities` 的返回（serde camelCase）。 */
export interface OsCapabilities {
  /** "windows" / "macos" / "linux" / "android"；探测失败时为 "unknown" */
  platform: string
  /** Windows 构建号。null 表示探测失败，不是“不支持” */
  windowsBuild: number | null
  supportsMica: boolean
}

const UNKNOWN: OsCapabilities = {
  platform: 'unknown',
  windowsBuild: null,
  supportsMica: false,
}

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/**
 * 用户没存过玻璃开关时的默认值。
 * 1. 用户存过 → 永远听用户的
 * 2. 确认是 Windows 且读到了构建号 → 用是否支持 Mica 决定
 * 3. 其余（非 Windows / 探测失败 / 浏览器）→ true，由调用方再按可用性收敛
 */
export function osDefaultGlass(caps: OsCapabilities, stored: string | null): boolean {
  if (stored !== null) return stored !== '0'
  if (caps.platform === 'windows' && caps.windowsBuild !== null) return caps.supportsMica
  return true
}

/** 只有“确认是 Windows、确认读到了构建号、且那个版本不支持”才判定为不支持。 */
export function micaUnsupported(caps: OsCapabilities): boolean {
  return (
    caps.platform === 'windows' &&
    caps.windowsBuild !== null &&
    !caps.supportsMica
  )
}

async function probe(timeoutMs: number): Promise<OsCapabilities> {
  if (!isTauri) return UNKNOWN
  try {
    const caps = await Promise.race([
      invoke<OsCapabilities>('get_os_capabilities'),
      new Promise<OsCapabilities>((_, reject) =>
        setTimeout(() => reject(new Error('get_os_capabilities timeout')), timeoutMs),
      ),
    ])
    if (!caps || typeof caps !== 'object' || typeof caps.supportsMica !== 'boolean') {
      return UNKNOWN
    }
    return caps
  } catch {
    return UNKNOWN
  }
}

let cached: Promise<OsCapabilities> | null = null

/** 启动时探测一次，结果缓存；带超时，避免 invoke 卡住窗口不出现。 */
export function loadOsCapabilities(timeoutMs = 500): Promise<OsCapabilities> {
  if (!cached) cached = probe(timeoutMs)
  return cached
}

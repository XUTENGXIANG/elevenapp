import { invoke } from '@tauri-apps/api/core'
import { getVersion } from '@tauri-apps/api/app'
import { listen } from '@tauri-apps/api/event'

/**
 * 在线更新。
 *
 * 发布链路：本地 `npm run release` → 打 arm64 APK → `gh release create` 上传
 * APK + latest.json。客户端只认 Release 里的 `latest.json`，不解析 tag，
 * 这样版本号、sha256、更新说明都由发布脚本一次性写死，服务端不需要任何逻辑。
 *
 * 国内加速：GitHub 与 api.github.com 在国内时通时不通。`MIRROR` 填上反代前缀
 * （见 infra/cf-worker）后，清单和安装包都走镜像，直连只作为回退。
 */

const OWNER = 'XUTENGXIANG'
const REPO = 'elevenapp'

/**
 * 加速前缀，形如 `https://cdn.example.com/elevenapp`，末尾不带斜杠。
 * 留空 = 直连 GitHub。镜像只需提供两个路径：
 *   GET {MIRROR}/latest.json          → Release 里的清单
 *   GET {MIRROR}/<asset 文件名>        → Release 资产
 */
const MIRROR = ''

const API_LATEST = `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`
const MANIFEST_NAME = 'latest.json'
const SKIP_KEY = 'elevenapp.update.skip'

export interface UpdateInfo {
  version: string
  versionCode: number
  apkUrl: string
  sha256: string
  size: number
  notes: string
  publishedAt: string
}

export interface DownloadProgress {
  received: number
  total: number | null
}

/** 只用来做「谁更新」的判断，不参与展示 */
function versionParts(version: string): number[] {
  return version
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .slice(0, 3)
    .map((part) => Number.parseInt(part, 10) || 0)
}

/** >0 表示 a 比 b 新 */
export function compareVersion(a: string, b: string): number {
  const pa = versionParts(a)
  const pb = versionParts(b)
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.json()) as T
}

function withMirror(path: string): string[] {
  const candidates: string[] = []
  if (MIRROR) candidates.push(`${MIRROR}/${path}`)
  candidates.push(`https://github.com/${OWNER}/${REPO}/releases/latest/download/${path}`)
  return candidates
}

/**
 * 取最新版本清单。
 *
 * 有镜像时先打镜像（一次请求拿全）；没有镜像走 GitHub API 找到 latest.json
 * 资产再取一次。两条路都失败就直接返回 null——检查更新失败不该打扰用户。
 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  const localVersion = await getVersion()

  let manifest: UpdateInfo | null = null

  if (MIRROR) {
    for (const url of withMirror(MANIFEST_NAME)) {
      try {
        manifest = await fetchJson<UpdateInfo>(url)
        break
      } catch {
        // 换下一个候选
      }
    }
  }

  if (!manifest) {
    try {
      const release = await fetchJson<{
        tag_name: string
        published_at: string
        body: string
        assets: Array<{ name: string; browser_download_url: string; size: number }>
      }>(API_LATEST)

      const asset = release.assets.find((item) => item.name === MANIFEST_NAME)
      if (asset) {
        manifest = await fetchJson<UpdateInfo>(asset.browser_download_url)
      } else {
        // 老版本 Release 没有清单时的兜底：直接拿 APK 资产
        const apk = release.assets.find((item) => item.name.endsWith('.apk'))
        if (apk) {
          manifest = {
            version: release.tag_name.replace(/^v/i, ''),
            versionCode: 0,
            apkUrl: apk.browser_download_url,
            sha256: '',
            size: apk.size,
            notes: release.body ?? '',
            publishedAt: release.published_at,
          }
        }
      }
    } catch {
      return null
    }
  }

  if (!manifest) return null
  if (compareVersion(manifest.version, localVersion) <= 0) return null
  return manifest
}

/** 用户选择「忽略此版本」后不再提示 */
export function skipVersion(version: string) {
  try {
    localStorage.setItem(SKIP_KEY, version)
  } catch {
    // 存储不可用就算了，下次启动再提示一次
  }
}

export function isVersionSkipped(version: string): boolean {
  try {
    return localStorage.getItem(SKIP_KEY) === version
  } catch {
    return false
  }
}

/** 安装包文件名固定带上版本号，方便在缓存目录里辨认，也避免覆盖正在下载的文件 */
export function apkFileName(info: UpdateInfo): string {
  return `elevenapp-${info.version}.apk`
}

/**
 * 下载安装包并拉起系统安装器。
 *
 * 下载走 Rust（流式写盘 + sha256 校验 + 进度事件），安装走 Kotlin 的 FileProvider
 * Intent。返回值是本地路径，失败时抛出可直接展示的中文错误。
 */
export async function downloadAndInstall(
  info: UpdateInfo,
  onProgress?: (progress: DownloadProgress) => void,
): Promise<void> {
  const unlisten = onProgress
    ? await listen<DownloadProgress>('apk-update-progress', (event) => onProgress(event.payload))
    : undefined

  try {
    const path = await invoke<string>('apk_download', {
      url: info.apkUrl,
      sha256: info.sha256 || null,
      fileName: apkFileName(info),
    })
    await invoke('apk_install', { path })
  } finally {
    unlisten?.()
  }
}

/** 是否已授权「安装未知应用」；未授权时系统安装器会自己引导，但提前提示更清楚 */
export async function canInstallApks(): Promise<boolean> {
  try {
    return await invoke<boolean>('apk_can_install')
  } catch {
    return true
  }
}

export async function openInstallPermission(): Promise<void> {
  await invoke('apk_open_install_settings')
}

/** 桌面端不支持在应用内覆盖安装，更新入口要藏起来 */
export function isAndroid(): boolean {
  return /Android/i.test(navigator.userAgent)
}

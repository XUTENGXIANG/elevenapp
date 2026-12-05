import { useCallback, useEffect, useRef, useState } from 'react'
import { Dialog } from './ui/dialog'
import { Button } from './ui/button'
import { Icon } from './ui/icon'
import { getVersion } from '@tauri-apps/api/app'
import {
  canInstallApks,
  checkForUpdate,
  downloadAndInstall,
  isAndroid,
  isVersionSkipped,
  skipVersion,
  type UpdateInfo,
} from '../lib/updater'

/**
 * 启动后静默检查一次更新，有新版才弹窗。
 *
 * 只在 Android 生效：桌面端是本地 exe，覆盖安装走的不是这条链路。
 * 检查失败保持安静——网络不通、被墙、GitHub 限流都不该变成启动弹窗。
 */

const CHECK_DELAY = 2500

type Phase = 'idle' | 'available' | 'downloading' | 'installing' | 'error'

function formatSize(bytes: number): string {
  if (!bytes) return ''
  const mb = bytes / 1024 / 1024
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function UpdatePrompt() {
  const [phase, setPhase] = useState<Phase>('idle')
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [localVersion, setLocalVersion] = useState('')
  const [progress, setProgress] = useState<{ received: number; total: number | null } | null>(null)
  const [message, setMessage] = useState('')
  const [needsPermission, setNeedsPermission] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (!isAndroid() || started.current) return
    started.current = true

    const timer = window.setTimeout(async () => {
      try {
        const [found, current] = await Promise.all([checkForUpdate(), getVersion()])
        if (!found || isVersionSkipped(found.version)) return
        setInfo(found)
        setLocalVersion(current)
        setNeedsPermission(!(await canInstallApks()))
        setPhase('available')
      } catch {
        // 静默失败
      }
    }, CHECK_DELAY)

    return () => window.clearTimeout(timer)
  }, [])

  const handleClose = useCallback(() => {
    if (phase === 'downloading' || phase === 'installing') return
    setPhase('idle')
    setMessage('')
  }, [phase])

  const handleUpdate = useCallback(async () => {
    if (!info) return
    setPhase('downloading')
    setMessage('')
    setProgress({ received: 0, total: info.size || null })

    try {
      await downloadAndInstall(info, (next) => {
        setProgress({ received: next.received, total: next.total })
      })
      setPhase('installing')
    } catch (error) {
      setPhase('error')
      setMessage(error instanceof Error ? error.message : String(error))
    }
  }, [info])

  const handleSkip = useCallback(() => {
    if (info) skipVersion(info.version)
    setPhase('idle')
  }, [info])

  if (!info) return null

  const percent =
    progress && progress.total
      ? Math.min(100, Math.round((progress.received / progress.total) * 100))
      : null

  const downloading = phase === 'downloading'
  const installing = phase === 'installing'

  return (
    <Dialog
      open={phase !== 'idle'}
      onClose={handleClose}
      title={`发现新版本 ${info.version}`}
      description={
        localVersion ? `当前 ${localVersion} · 新版本 ${info.version}` : undefined
      }
      footer={
        phase === 'error' ? (
          <>
            <Button variant="ghost" onClick={handleClose}>
              关闭
            </Button>
            <Button onClick={handleUpdate}>重试</Button>
          </>
        ) : installing ? null : (
          <>
            <Button variant="ghost" onClick={handleSkip} disabled={downloading}>
              跳过此版本
            </Button>
            <Button onClick={handleUpdate} disabled={downloading}>
              {downloading ? '下载中…' : '下载并安装'}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-3">
        {info.notes && (
          <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl bg-muted/50 p-3 text-[12px] leading-5 text-muted-foreground">
            {info.notes}
          </div>
        )}

        <div className="flex items-center justify-between text-[12px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Icon name="download" size={13} />
            {formatSize(info.size) || '未知大小'}
          </span>
          {percent !== null && <span>{percent}%</span>}
        </div>

        {(downloading || installing) && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-brand-strong transition-[width] duration-200"
              style={{ width: `${installing ? 100 : percent ?? 15}%` }}
            />
          </div>
        )}

        {installing && (
          <p className="text-[12px] leading-5 text-muted-foreground">
            安装包已下载完成，正在打开系统安装器…
          </p>
        )}

        {needsPermission && phase === 'available' && (
          <p className="rounded-xl bg-amber-500/10 p-3 text-[12px] leading-5 text-amber-600 dark:text-amber-400">
            首次安装需要在系统弹窗里允许「安装未知应用」，否则安装器会被拦下。
          </p>
        )}

        {phase === 'error' && (
          <p className="rounded-xl bg-danger/10 p-3 text-[12px] leading-5 text-danger">
            {message || '更新失败，请稍后重试'}
          </p>
        )}
      </div>
    </Dialog>
  )
}

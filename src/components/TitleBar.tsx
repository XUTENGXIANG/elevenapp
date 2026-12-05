import type { ReactNode } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { cn } from '../lib/utils'
import { platform } from '../platform'
import { Icon } from './ui/icon'
import { Tip } from './Tip'

export type Theme = 'dark' | 'light'

function IconButton({
  label,
  onClick,
  className,
  children,
}: {
  label: string
  onClick: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <Tip label={label} className="flex h-full items-center">
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className={cn(
          'flex h-full w-8 items-center justify-center rounded-2xl text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300',
          className,
        )}
      >
        {children}
      </button>
    </Tip>
  )
}

/**
 * 36px 自绘标题栏，布局与 ImageFilter 一致：
 * 左侧产品名（11px / zinc-500），右侧图标按钮 + 窗口三键（40px 宽，圆角悬停）。
 */
export function TitleBar({
  theme,
  onToggleTheme,
}: {
  theme: Theme
  onToggleTheme: () => void
}) {
  const isTauri = platform.name === 'tauri'

  async function control(action: 'minimize' | 'maximize' | 'close') {
    if (!isTauri) return
    const win = getCurrentWindow()
    if (action === 'minimize') await win.minimize()
    else if (action === 'maximize') await win.toggleMaximize()
    else await win.close()
  }

  return (
    <div
      data-tauri-drag-region
      className="flex h-9 flex-shrink-0 select-none items-center justify-between px-1 transition-colors duration-200"
    >
      <span className="ml-3 text-[11px] text-zinc-400">ElevenApp</span>

      <div className="flex h-[30px] items-center">
        <IconButton
          label={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
          onClick={onToggleTheme}
        >
          <Icon
            name={theme === 'dark' ? 'sun' : 'moon'}
            size={15}
            strokeWidth={2.2}
          />
        </IconButton>

        {isTauri && (
          <>
            <Tip label="最小化" className="flex h-full items-center">
              <button
                type="button"
                aria-label="最小化"
                onClick={() => void control('minimize')}
                className="flex h-full w-10 items-center justify-center rounded-2xl text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
              >
                <svg width="10" height="1">
                  <rect width="10" height="1" fill="currentColor" />
                </svg>
              </button>
            </Tip>
            <Tip label="最大化" className="flex h-full items-center">
              <button
                type="button"
                aria-label="最大化"
                onClick={() => void control('maximize')}
                className="flex h-full w-10 items-center justify-center rounded-2xl text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
              >
                <svg width="10" height="10" viewBox="0 0 10 10">
                  <rect
                    x="0.5"
                    y="0.5"
                    width="9"
                    height="9"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1"
                  />
                </svg>
              </button>
            </Tip>
            <Tip label="关闭" className="flex h-full items-center">
              <button
                type="button"
                aria-label="关闭"
                onClick={() => void control('close')}
                className="flex h-full w-10 items-center justify-center rounded-2xl text-zinc-500 transition-colors hover:bg-red-400/10 hover:text-red-400"
              >
                <Icon name="close" size={14} strokeWidth={2.4} />
              </button>
            </Tip>
          </>
        )}
      </div>
    </div>
  )
}

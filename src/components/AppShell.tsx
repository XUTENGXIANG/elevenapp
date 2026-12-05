import { useEffect, useState, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { cn } from '../lib/utils'
import { store } from '../lib/db'
import {
  micaUnsupported,
  osDefaultGlass,
  type OsCapabilities,
} from '../lib/os-capabilities'
import { platform } from '../platform'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { Icon, type IconName } from './ui/icon'
import { InfoRow, InfoSection } from './ui/info'
import { FloatingPanel } from './FloatingPanel'
import { TitleBar, type Theme } from './TitleBar'

export type Route = 'notes' | 'todos' | 'scan'

type ShellDialog = 'settings' | 'help' | 'account'

const footerItems: Array<{ id: ShellDialog; label: string; icon: IconName }> = [
  { id: 'settings', label: '设置', icon: 'settings' },
  { id: 'help', label: '帮助', icon: 'help' },
  { id: 'account', label: '账户', icon: 'user' },
]

interface AppShellProps {
  route: Route
  onRouteChange: (route: Route) => void
  osCapabilities: OsCapabilities
  children: ReactNode
}

interface Counts {
  notes: number
  todosLeft: number
}

function HelpSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      <div className="space-y-1 text-[12px] leading-5 text-zinc-400">{children}</div>
    </section>
  )
}

export function AppShell({
  route,
  onRouteChange,
  osCapabilities,
  children,
}: AppShellProps) {
  const [counts, setCounts] = useState<Counts>({ notes: 0, todosLeft: 0 })
  const [dialog, setDialog] = useState<ShellDialog | null>(null)
  const [theme, setTheme] = useState<Theme>(() =>
    localStorage.getItem('elevenapp-theme') === 'light' ? 'light' : 'dark',
  )

  const micaBlocked = micaUnsupported(osCapabilities)
  // 只有 Tauri 桌面窗口、且确认是 Windows（或探测失败但仍在 Tauri 里）才尝试 Mica。
  const glassAvailable =
    platform.name === 'tauri' &&
    (osCapabilities.platform === 'windows' || osCapabilities.platform === 'unknown') &&
    !micaBlocked
  const [glassEnabled, setGlassEnabled] = useState(
    () =>
      glassAvailable &&
      osDefaultGlass(osCapabilities, localStorage.getItem('elevenapp-glass')),
  )
  const glassActive = glassEnabled && glassAvailable

  useEffect(() => {
    const root = document.documentElement
    if (theme === 'dark') {
      root.classList.add('dark')
      root.setAttribute('data-theme', 'dark')
    } else {
      root.classList.remove('dark')
      root.setAttribute('data-theme', 'light')
    }
    localStorage.setItem('elevenapp-theme', theme)
  }, [theme])

  // 开关或主题变化时应用/清除原生 Mica。不可用时不动窗口，保持不透明背景。
  useEffect(() => {
    localStorage.setItem('elevenapp-glass', glassEnabled ? '1' : '0')
    if (!glassAvailable) return
    invoke('set_glass_bg', { enabled: glassEnabled, dark: theme === 'dark' }).catch(() => {})
  }, [glassEnabled, theme, glassAvailable])

  useEffect(() => {
    let alive = true
    const load = async () => {
      const [notes, todos] = await Promise.all([store.listNotes(), store.listTodos()])
      if (!alive) return
      setCounts({
        notes: notes.length,
        todosLeft: todos.filter((todo) => !todo.done).length,
      })
    }
    void load()
    const handler = () => void load()
    window.addEventListener('elevenapp:data-changed', handler)
    return () => {
      alive = false
      window.removeEventListener('elevenapp:data-changed', handler)
    }
  }, [])

  const items: Array<{ id: Route; label: string; icon: IconName; count?: number }> = [
    { id: 'notes', label: '笔记', icon: 'note', count: counts.notes },
    { id: 'todos', label: '待办', icon: 'check', count: counts.todosLeft },
    // 手写笔记的条数在云端，侧栏不去拉；进页面后自会显示
    { id: 'scan', label: '手写笔记', icon: 'camera' },
  ]

  return (
    // Do NOT add a color transition here (e.g. transition-colors): the webview is
    // transparent, so fading between bg-transparent and bg-zinc-950 passes through a
    // semi-transparent state with no Mica behind it, flashing the desktop through.
    <div
      className={cn(
        'relative isolate flex h-full flex-col overflow-hidden text-zinc-100',
        glassActive ? 'bg-transparent' : 'bg-zinc-950',
      )}
    >
      {/* 极光背景始终渲染。Mica 只是一块中性灰底（深色下约 rgb(32,32,32)），
          换成它当背景后画面没有任何色彩和梯度，玻璃没有可弯之物，深色模式就塌成
          一片灰白纸板——这正是"发白"的来源。开着 Mica 时把这层压成半透明薄纱：
          桌面的模糊仍然透出来，颜色和曲率也回来了。
          背景层是绝对定位，必须走负层级 + isolate，否则会盖住静态的标题栏。 */}
      {/* 这里同样不能加 transition-opacity：切换 Mica 的瞬间窗口既没有原生材质也没有
          不透明底，渐变的半透明中间态会直接漏出桌面（与根容器禁用 transition-colors 同理）。 */}
      <div
        aria-hidden="true"
        className={cn(
          'app-bg pointer-events-none absolute inset-0 -z-10',
          glassActive ? 'opacity-80' : 'opacity-100',
        )}
      />
      <TitleBar
        theme={theme}
        onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
      />

      <div className="flex min-h-0 flex-1">
        <FloatingPanel
          side="left"
          title="工作区"
          footer={
            <div className="grid grid-cols-3 gap-1 border-t border-zinc-800/60 p-1.5 dark:border-white/[0.06]">
              {footerItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setDialog(item.id)}
                  className="press-row flex h-7 items-center justify-center gap-1.5 rounded-2xl text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800/60 hover:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                >
                  <Icon name={item.icon} size={13} strokeWidth={2.2} />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          }
        >
          <div className="flex flex-col">
            <div className="flex items-center justify-between px-2.5 pb-1 pt-2">
              <span className="text-[11px] font-medium tracking-[0.12em] text-zinc-400">
                导航
              </span>
              <span className="text-[11px] tabular-nums text-zinc-500">本地</span>
            </div>

            <div className="space-y-0.5 px-2.5 pb-1.5">
              {items.map((item) => {
                const active = route === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onRouteChange(item.id)}
                    data-selected={active}
                    className={cn(
                      'press-row relative flex w-full items-center gap-2 rounded-2xl py-1.5 pl-2 pr-1.5 text-left text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 focus-visible:ring-offset-1 focus-visible:ring-offset-zinc-900',
                      active
                        ? 'bg-emerald-500/10 text-emerald-300'
                        : 'text-zinc-400 hover:bg-zinc-800/60',
                    )}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 h-3.5 w-[2px] -translate-y-1/2 rounded-full bg-emerald-400"
                      />
                    )}
                    <Icon
                      name={item.icon}
                      size={14}
                      strokeWidth={2.2}
                      className={cn('flex-shrink-0', active ? 'text-brand' : 'text-zinc-500')}
                    />
                    <span className="truncate">{item.label}</span>
                    {item.count !== undefined && (
                      <span
                        className={cn(
                          'ml-auto flex-shrink-0 text-[11px] tabular-nums',
                          active ? 'text-brand-hover/70' : 'text-zinc-400',
                        )}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            <div className="my-1.5 border-t border-zinc-800/60 dark:border-white/[0.06]" />

            <div className="px-2.5 pb-1 pt-0.5">
              <span className="text-[11px] font-medium tracking-[0.12em] text-zinc-400">
                状态
              </span>
            </div>
            <div className="space-y-1.5 px-2.5 pb-2 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">数据</span>
                <span className="truncate text-zinc-300">本地 SQLite</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">云同步</span>
                <span className="text-zinc-300">仅手写笔记</span>
              </div>
            </div>
          </div>
        </FloatingPanel>

        <div className="flex min-h-0 min-w-0 flex-1">{children}</div>
      </div>

      <Dialog
        open={dialog === 'settings'}
        onClose={() => setDialog(null)}
        title="设置"
        description="外观与本地数据设置。"
        footer={
          <Button size="sm" variant="outline" onClick={() => setDialog(null)}>
            关闭
          </Button>
        }
      >
        <div className="space-y-4">
          <section>
            <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              外观
            </h3>
            <div className="flex w-fit overflow-hidden rounded-2xl border border-border text-sm">
              {(['dark', 'light'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTheme(value)}
                  className={cn(
                    'px-3 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                    theme === value
                      ? 'bg-foreground text-background'
                      : 'text-muted-foreground hover:bg-muted',
                  )}
                >
                  {value === 'dark' ? '深色' : '浅色'}
                </button>
              ))}
            </div>
          </section>

          <section>
            <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              窗口
            </h3>
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-800/40 p-3">
              <div className="min-w-0">
                <p className="text-[12px] text-zinc-300">毛玻璃（Mica）</p>
                <p className="mt-0.5 text-[12px] leading-4 text-zinc-400">
                  {glassAvailable
                    ? 'Windows 11 原生半透明背景，其上叠加应用自绘光晕；关闭后只用自绘背景。'
                    : micaBlocked
                      ? '当前系统不支持 Mica（需要 Windows 11）。'
                      : '仅在 Tauri 桌面窗口中可用。'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={glassEnabled}
                aria-label="毛玻璃（Mica）"
                disabled={!glassAvailable}
                onClick={() => setGlassEnabled((value) => !value)}
                className={cn(
                  'relative h-5 w-9 flex-shrink-0 rounded-full transition-colors',
                  glassEnabled ? 'bg-emerald-500' : 'bg-zinc-700',
                  !glassAvailable && 'cursor-not-allowed opacity-40',
                )}
              >
                <span
                  className={cn(
                    'absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform',
                    glassEnabled && 'translate-x-4',
                  )}
                />
              </button>
            </div>
          </section>

          <InfoSection title="数据">
            <InfoRow
              label="存储"
              value={platform.name === 'tauri' ? '本机 SQLite' : '浏览器 localStorage'}
            />
            <InfoRow label="云同步" value="仅手写笔记" />
          </InfoSection>
        </div>
      </Dialog>

      <Dialog
        open={dialog === 'help'}
        onClose={() => setDialog(null)}
        title="帮助"
        description="ElevenApp 的日常用法。"
        footer={
          <Button size="sm" variant="outline" onClick={() => setDialog(null)}>
            关闭
          </Button>
        }
      >
        <div className="space-y-4">
          <HelpSection title="笔记">
            <p>点工具栏「新建笔记」创建；卡片选中后在右侧查看详情。</p>
            <p>搜索框会实时过滤标题与正文。</p>
          </HelpSection>
          <HelpSection title="待办">
            <p>顶部输入内容后按回车添加；勾选左侧复选框标记完成。</p>
            <p>「全部 / 未完成 / 已完成」可切换筛选。</p>
          </HelpSection>
          <HelpSection title="界面">
            <p>右上角切换深浅主题；面板标题栏可收起，顶部工具栏可折叠。</p>
          </HelpSection>
        </div>
      </Dialog>

      <Dialog
        open={dialog === 'account'}
        onClose={() => setDialog(null)}
        title="账户"
        description="笔记与待办在本机；手写笔记登录后同步到账号。"
        footer={
          <>
            <Button size="sm" variant="outline" onClick={() => setDialog(null)}>
              关闭
            </Button>
            <Button size="sm" disabled>
              登录（尚未开放）
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-800/40 p-3">
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-400">
              <Icon name="user" size={18} strokeWidth={2} />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] text-zinc-200">本地模式</p>
              <p className="truncate text-[12px] text-zinc-400">
                手写笔记在「手写笔记」页登录后使用
              </p>
            </div>
          </div>

          <InfoSection title="状态">
            <InfoRow label="模式" value="本地优先" />
            <InfoRow label="云同步" value="仅手写笔记" />
            <InfoRow
              label="存储"
              value={platform.name === 'tauri' ? '本机 SQLite' : '浏览器 localStorage'}
            />
          </InfoSection>
        </div>
      </Dialog>
    </div>
  )
}

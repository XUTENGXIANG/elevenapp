import { useEffect, useMemo, useState } from 'react'
import { CollapsibleBar } from '../../components/CollapsibleBar'
import { FloatingPanel } from '../../components/FloatingPanel'
import { Tip } from '../../components/Tip'
import { Button } from '../../components/ui/button'
import { Icon } from '../../components/ui/icon'
import { InfoRow, InfoSection } from '../../components/ui/info'
import { store } from '../../lib/db'
import { cn } from '../../lib/utils'
import type { Todo } from '../../types'

type Filter = 'all' | 'active' | 'done'

const filters: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'active', label: '未完成' },
  { id: 'done', label: '已完成' },
]

function formatTime(ts: number) {
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function TodosPage() {
  const [todos, setTodos] = useState<Todo[]>([])
  const [filter, setFilter] = useState<Filter>('all')
  const [title, setTitle] = useState('')
  const [selected, setSelected] = useState<Todo | null>(null)
  const [toolbarOpen, setToolbarOpen] = useState(true)

  async function refresh() {
    const next = await store.listTodos()
    setTodos(next)
    setSelected((current) => (current ? next.find((t) => t.id === current.id) ?? null : null))
    window.dispatchEvent(new Event('elevenapp:data-changed'))
  }

  useEffect(() => {
    void refresh()
  }, [])

  const remaining = todos.filter((todo) => !todo.done).length

  const visible = useMemo(() => {
    if (filter === 'active') return todos.filter((todo) => !todo.done)
    if (filter === 'done') return todos.filter((todo) => todo.done)
    return todos
  }, [todos, filter])

  async function add() {
    const trimmed = title.trim()
    if (!trimmed) return
    const todo: Todo = {
      id: crypto.randomUUID(),
      title: trimmed,
      done: 0,
      created_at: Date.now(),
    }
    await store.upsertTodo(todo)
    setTitle('')
    setSelected(todo)
    await refresh()
  }

  async function toggle(todo: Todo) {
    await store.upsertTodo({ ...todo, done: todo.done ? 0 : 1 })
    await refresh()
  }

  async function remove(todo: Todo) {
    await store.deleteTodo(todo.id)
    if (selected?.id === todo.id) setSelected(null)
    await refresh()
  }

  return (
    <>
      <main className="relative min-w-0 flex-1 bg-grid">
        <div className="absolute left-0 right-0 top-0 z-40">
          <CollapsibleBar
            align="top"
            expanded={toolbarOpen}
            onToggle={() => setToolbarOpen((open) => !open)}
            collapseInside
          >
            <div className="flex min-h-9 flex-wrap items-center gap-2 px-4 py-1">
              <span className="shrink-0 whitespace-nowrap text-[11px] text-zinc-400">
                还剩 {remaining} 项
              </span>

              <div className="flex shrink-0 overflow-hidden rounded-2xl border border-zinc-700 text-[11px]">
                {filters.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFilter(item.id)}
                    className={cn(
                      'px-2 py-1 transition-colors',
                      filter === item.id
                        ? 'bg-zinc-700 text-zinc-100'
                        : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-300',
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="min-w-[180px] flex-1">
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void add()
                  }}
                  placeholder="添加一项待办，回车确认"
                  className="h-5 w-full rounded-2xl border border-zinc-700/70 bg-zinc-800/60 px-2 text-[12px] leading-none text-zinc-300 outline-none transition-colors placeholder:text-zinc-400 focus:border-emerald-500/50"
                />
              </div>

              <div className="ml-auto flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void add()}
                  disabled={!title.trim()}
                  className="relative hit-24 shrink-0 whitespace-nowrap rounded bg-brand-strong px-2 py-0.5 text-[11px] text-white transition-colors hover:bg-brand disabled:pointer-events-none disabled:bg-zinc-800 disabled:text-zinc-400"
                >
                  添加
                </button>
                <Tip label="收起工具栏" className="flex items-center">
                  <button
                    type="button"
                    aria-label="收起工具栏"
                    onClick={() => setToolbarOpen(false)}
                    className="flex h-6 w-6 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
                  >
                    <Icon name="chevronUp" size={13} strokeWidth={2.4} />
                  </button>
                </Tip>
              </div>
            </div>
          </CollapsibleBar>
        </div>

        <div className="no-scrollbar h-full overflow-auto px-3 pb-3 pt-[calc(var(--top-bar-h,0px)+0.75rem)]">
          {visible.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <div className="max-w-md space-y-2 p-8 text-center">
                <h1 className="text-2xl font-light tracking-wide text-zinc-300">
                  {todos.length === 0 ? '待办' : '没有结果'}
                </h1>
                <p className="text-xs text-zinc-400">
                  {todos.length === 0
                    ? '还没有待办，在上方输入框添加第一项。'
                    : '当前筛选下没有待办。'}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {visible.map((todo) => {
                const active = selected?.id === todo.id
                return (
                  <div
                    key={todo.id}
                    data-selected={active}
                    className={cn(
                      'press-row group relative flex items-center gap-2.5 rounded-2xl border py-2 pl-2.5 pr-1.5 text-[12px] transition-[background-color,border-color,color]',
                      active
                        ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-800/60',
                    )}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 h-3.5 w-[2px] -translate-y-1/2 rounded-full bg-emerald-400"
                      />
                    )}
                    <input
                      type="checkbox"
                      checked={Boolean(todo.done)}
                      onChange={() => void toggle(todo)}
                      aria-label={todo.done ? '标记未完成' : '标记完成'}
                      className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => setSelected(todo)}
                      className={cn(
                        'min-w-0 flex-1 truncate rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50',
                        todo.done
                          ? 'text-zinc-400 line-through'
                          : active
                            ? 'text-emerald-300'
                            : 'text-zinc-300',
                      )}
                    >
                      {todo.title}
                    </button>
                    <span
                      className={cn(
                        'shrink-0 text-[11px] tabular-nums',
                        active ? 'text-brand-hover/70' : 'text-zinc-400',
                      )}
                    >
                      {formatTime(todo.created_at)}
                    </span>
                    <button
                      type="button"
                      aria-label="删除待办"
                      onClick={() => void remove(todo)}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-red-400/10 hover:text-red-400"
                    >
                      <Icon name="trash" size={12} strokeWidth={2.2} />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </main>

      <FloatingPanel
        side="right"
        title="待办详情"
        defaultOpen={false}
        autoOpenKey={selected?.id}
      >
        <div className="p-3">
          {selected ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-800/40 p-3">
                <p
                  className={cn(
                    'text-[13px] leading-5',
                    selected.done ? 'text-zinc-500 line-through' : 'text-zinc-200',
                  )}
                >
                  {selected.title}
                </p>
                <div className="mt-2 flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      selected.done ? 'bg-zinc-600' : 'bg-emerald-500',
                    )}
                  />
                  {selected.done ? '已完成' : '未完成'}
                </div>
              </div>

              <InfoSection title="信息">
                <InfoRow label="状态" value={selected.done ? '已完成' : '未完成'} />
                <InfoRow label="创建时间" value={formatTime(selected.created_at)} />
                <InfoRow label="编号" value={selected.id.slice(0, 8)} />
              </InfoSection>

              <div className="flex gap-2 pt-1">
                <Button
                  size="sm"
                  variant={selected.done ? 'outline' : 'primary'}
                  onClick={() => void toggle(selected)}
                >
                  {selected.done ? '标记未完成' : '标记完成'}
                </Button>
                <Button size="sm" variant="danger" onClick={() => void remove(selected)}>
                  删除
                </Button>
              </div>
            </div>
          ) : (
            <p className="mt-8 text-center text-xs text-zinc-400">选择一项待办查看详情</p>
          )}
        </div>
      </FloatingPanel>
    </>
  )
}

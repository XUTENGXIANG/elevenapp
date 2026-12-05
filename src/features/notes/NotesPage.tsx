import { useEffect, useMemo, useState } from 'react'
import { CollapsibleBar } from '../../components/CollapsibleBar'
import { FloatingPanel } from '../../components/FloatingPanel'
import { Tip } from '../../components/Tip'
import { Button } from '../../components/ui/button'
import { Dialog } from '../../components/ui/dialog'
import { Icon } from '../../components/ui/icon'
import { InfoRow, InfoSection } from '../../components/ui/info'
import { Input, Textarea } from '../../components/ui/input'
import { store } from '../../lib/db'
import { cn } from '../../lib/utils'
import type { Note } from '../../types'

function formatTime(ts: number) {
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function NotesPage() {
  const [notes, setNotes] = useState<Note[]>([])
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Note | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<Note | null>(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [toolbarOpen, setToolbarOpen] = useState(true)

  async function refresh() {
    const next = await store.listNotes()
    setNotes(next)
    setSelected((current) => (current ? next.find((n) => n.id === current.id) ?? null : null))
    window.dispatchEvent(new Event('elevenapp:data-changed'))
  }

  useEffect(() => {
    void refresh()
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return notes
    return notes.filter(
      (note) =>
        note.title.toLowerCase().includes(q) || note.content.toLowerCase().includes(q),
    )
  }, [notes, query])

  function openEditor(note?: Note) {
    setEditing(note ?? null)
    setTitle(note?.title ?? '')
    setContent(note?.content ?? '')
    setEditorOpen(true)
  }

  function closeEditor() {
    setEditorOpen(false)
    setEditing(null)
    setTitle('')
    setContent('')
  }

  async function save() {
    const trimmed = title.trim()
    if (!trimmed) return
    const note: Note = {
      id: editing?.id ?? crypto.randomUUID(),
      title: trimmed,
      content,
      updated_at: Date.now(),
    }
    await store.upsertNote(note)
    closeEditor()
    setSelected(note)
    await refresh()
  }

  async function remove(note: Note) {
    await store.deleteNote(note.id)
    if (selected?.id === note.id) setSelected(null)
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
                {query ? `匹配 ${filtered.length} 条` : `共 ${notes.length} 条`}
              </span>

              <div className="relative min-w-[160px] max-w-[280px] flex-1">
                <Icon
                  name="search"
                  size={11}
                  strokeWidth={2.2}
                  className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-zinc-400"
                />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="搜索笔记"
                  className="h-5 w-full rounded-2xl border border-zinc-700/70 bg-zinc-800/60 pl-6 pr-6 text-[12px] leading-none text-zinc-300 outline-none transition-colors placeholder:text-zinc-400 focus:border-emerald-500/50"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="清除搜索"
                    onClick={() => setQuery('')}
                    className="absolute right-1 top-1/2 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded text-zinc-400 transition-colors hover:text-zinc-300"
                  >
                    <Icon name="close" size={9} strokeWidth={2.4} />
                  </button>
                )}
              </div>

              <div className="ml-auto flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditor()}
                  className="relative hit-24 shrink-0 whitespace-nowrap rounded bg-brand-strong px-2 py-0.5 text-[11px] text-white transition-colors hover:bg-brand"
                >
                  新建笔记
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
          {filtered.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <div className="max-w-md space-y-2 p-8 text-center">
                <h1 className="text-2xl font-light tracking-wide text-zinc-300">
                  {query ? '没有结果' : '笔记'}
                </h1>
                <p className="text-xs text-zinc-400">
                  {query
                    ? '没有匹配的笔记，换个关键词试试。'
                    : '还没有笔记，点击工具栏的「新建笔记」开始记录。'}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid content-start grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
              {filtered.map((note) => {
                const active = selected?.id === note.id
                return (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => setSelected(note)}
                    className={cn(
                      'group relative flex h-40 flex-col overflow-hidden rounded-2xl border-2 bg-zinc-900 text-left transition-[border-color,box-shadow,background-color]',
                      active
                        ? 'border-brand-hover shadow-lg shadow-brand/20'
                        : 'border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800/50',
                    )}
                  >
                    <div className="flex items-center justify-between px-3 pt-2.5">
                      <span
                        className={cn(
                          'rounded px-1.5 py-0.5 text-[10px] font-medium',
                          active
                            ? 'bg-brand-strong/20 text-brand-hover'
                            : 'bg-zinc-800 text-zinc-400',
                        )}
                      >
                        NOTE
                      </span>
                      <span
                        className={cn(
                          'text-[10px] tabular-nums',
                          active ? 'text-brand-hover/70' : 'text-zinc-400',
                        )}
                      >
                        {formatTime(note.updated_at)}
                      </span>
                    </div>

                    <div className="min-h-0 flex-1 px-3 pt-2">
                      <h3 className="line-clamp-1 font-heading text-[15px] leading-snug text-zinc-200">
                        {note.title}
                      </h3>
                      <p className="mt-1.5 line-clamp-3 text-[12px] leading-5 text-zinc-400">
                        {note.content || '暂无内容'}
                      </p>
                    </div>

                    <div className="flex items-center justify-between px-3 pb-2.5 text-[11px] text-zinc-400">
                      <span className="truncate tabular-nums">
                        {note.content.length} 字
                      </span>
                      {active ? (
                        <Icon
                          name="check"
                          size={11}
                          strokeWidth={2.6}
                          className="text-brand-hover"
                        />
                      ) : (
                        <Icon
                          name="chevronRight"
                          size={11}
                          className="opacity-0 transition-opacity group-hover:opacity-100"
                        />
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </main>

      <FloatingPanel
        side="right"
        title="笔记详情"
        defaultOpen={false}
        autoOpenKey={selected?.id}
      >
        <div className="p-3">
          {selected ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-800/40 p-3">
                <h3 className="font-heading text-[15px] leading-snug text-zinc-200">
                  {selected.title}
                </h3>
                <p className="no-scrollbar mt-2 max-h-52 overflow-auto whitespace-pre-wrap text-[12px] leading-5 text-zinc-400">
                  {selected.content || '暂无内容'}
                </p>
              </div>

              <InfoSection title="信息">
                <InfoRow label="更新时间" value={formatTime(selected.updated_at)} />
                <InfoRow label="字符数" value={String(selected.content.length)} />
                <InfoRow label="编号" value={selected.id.slice(0, 8)} />
              </InfoSection>

              <div className="flex gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={() => openEditor(selected)}>
                  编辑
                </Button>
                <Button size="sm" variant="danger" onClick={() => void remove(selected)}>
                  删除
                </Button>
              </div>
            </div>
          ) : (
            <p className="mt-8 text-center text-xs text-zinc-400">选择一条笔记查看详情</p>
          )}
        </div>
      </FloatingPanel>

      <Dialog
        open={editorOpen}
        onClose={closeEditor}
        title={editing ? '编辑笔记' : '新建笔记'}
        description="标题必填；内容保存在本机 SQLite。"
        footer={
          <>
            <Button size="sm" variant="outline" onClick={closeEditor}>
              取消
            </Button>
            <Button size="sm" onClick={() => void save()} disabled={!title.trim()}>
              {editing ? '保存修改' : '保存'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="标题"
            autoFocus
          />
          <Textarea
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder="写点什么…"
            className="min-h-40"
          />
        </div>
      </Dialog>
    </>
  )
}

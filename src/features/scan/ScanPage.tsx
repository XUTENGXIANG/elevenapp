import { useEffect, useMemo, useRef, useState } from 'react'
import { CollapsibleBar } from '../../components/CollapsibleBar'
import { FloatingPanel } from '../../components/FloatingPanel'
import { Button } from '../../components/ui/button'
import { Dialog } from '../../components/ui/dialog'
import { Icon } from '../../components/ui/icon'
import { InfoRow, InfoSection } from '../../components/ui/info'
import { Input, Textarea } from '../../components/ui/input'
import { cn } from '../../lib/utils'
import type { ScanDraft, ScanNote } from '../../types'
import { AuthDialog } from './AuthDialog'
import { MindMap } from './MindMap'
import { RecognizeDialog } from './RecognizeDialog'
import {
  compressImage,
  listVisionModels,
  pickDefaultModel,
  rebuildOutline,
  recognizeHandwriting,
} from './ocr'
import {
  getSessionUser,
  listScans,
  saveScan,
  signOut,
  signedImageUrl,
  signedImageUrls,
  softDeleteScan,
  uploadScanImage,
  type SessionUser,
} from './scan-api'

function formatTime(ts: number) {
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function countNodes(node: { children: unknown[] }): number {
  let total = 1
  for (const child of node.children as Array<{ children: unknown[] }>) {
    total += countNodes(child)
  }
  return total
}

interface DraftState {
  value: ScanDraft
  preview: string
  blob: Blob
  fileName: string
}

export function ScanPage() {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [booting, setBooting] = useState(true)
  const [authOpen, setAuthOpen] = useState(false)

  const [notes, setNotes] = useState<ScanNote[]>([])
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const [models, setModels] = useState<Array<{ id: string; name?: string }>>([])
  const [model, setModel] = useState('')
  const [toolbarOpen, setToolbarOpen] = useState(true)

  const [busy, setBusy] = useState<{ label: string; progress: number } | null>(null)
  const [draft, setDraft] = useState<DraftState | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [mapOpen, setMapOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editBody, setEditBody] = useState('')
  const [cover, setCover] = useState<string | null>(null)

  const fileRef = useRef<HTMLInputElement>(null)

  const selected = useMemo(
    () => notes.find((note) => note.clientId === selectedId) ?? null,
    [notes, selectedId],
  )

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    if (!keyword) return notes
    return notes.filter(
      (note) =>
        note.title.toLowerCase().includes(keyword) ||
        note.markdown.toLowerCase().includes(keyword),
    )
  }, [notes, query])

  async function loadNotes() {
    const list = await listScans()
    setNotes(list)
    const keys = list.map((note) => note.images[0]?.key).filter((key): key is string => Boolean(key))
    if (keys.length > 0) {
      setThumbs(await signedImageUrls(keys))
    }
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      const session = await getSessionUser()
      if (!alive) return
      setUser(session)
      setBooting(false)
      if (!session) return
      try {
        await loadNotes()
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : '读取笔记失败')
      }
      try {
        const vision = await listVisionModels()
        if (!alive) return
        setModels(vision)
        setModel(pickDefaultModel(vision))
      } catch {
        // 模型列表拉不到不影响已有笔记，识别时会给出提示
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  // 详情面板换图时重新签名，签名链接一小时过期，长期停留也不至于裂图
  useEffect(() => {
    let alive = true
    const key = selected?.images[0]?.key
    if (!key) {
      setCover(null)
      return
    }
    void signedImageUrl(key).then((url) => {
      if (alive) setCover(url)
    })
    return () => {
      alive = false
    }
  }, [selected?.clientId])

  async function handleFile(file: File) {
    setError('')
    try {
      setBusy({ label: '正在压缩图片', progress: 0 })
      const { blob } = await compressImage(file)
      setBusy({ label: '正在识别手写内容', progress: 0 })
      const value = await recognizeHandwriting(blob, {
        model: model || 'auto',
        onProgress: (chars) => setBusy({ label: '正在识别手写内容', progress: chars }),
      })
      setDraft({ value, preview: URL.createObjectURL(blob), blob, fileName: file.name })
    } catch (err) {
      setError(err instanceof Error ? err.message : '识别失败')
    } finally {
      setBusy(null)
    }
  }

  async function commitDraft(payload: { title: string; markdown: string }) {
    if (!draft || !user) return
    setSaving(true)
    setError('')
    try {
      const image = await uploadScanImage(draft.blob, user.id, draft.fileName)
      const now = Date.now()
      const note: ScanNote = {
        clientId: crypto.randomUUID(),
        title: payload.title,
        markdown: payload.markdown,
        outline: rebuildOutline(payload),
        rawText: draft.value.rawText,
        images: [image],
        status: 'recognized',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      }
      await saveScan(note)
      URL.revokeObjectURL(draft.preview)
      setDraft(null)
      await loadNotes()
      setSelectedId(note.clientId)
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function commitEdit() {
    if (!selected) return
    const title = editTitle.trim()
    if (!title) return
    setSaving(true)
    setError('')
    try {
      await saveScan({
        ...selected,
        title,
        markdown: editBody,
        outline: rebuildOutline({ title, markdown: editBody }),
        status: 'edited',
        updatedAt: Date.now(),
      })
      setEditOpen(false)
      await loadNotes()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function removeNote(note: ScanNote) {
    setError('')
    try {
      await softDeleteScan(note)
      setSelectedId(null)
      await loadNotes()
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败')
    }
  }

  async function handleSignOut() {
    await signOut()
    setUser(null)
    setNotes([])
    setThumbs({})
    setSelectedId(null)
  }

  if (booting) {
    return (
      <main className="flex min-w-0 flex-1 items-center justify-center bg-grid">
        <div className="flex flex-col items-center gap-3">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-brand border-t-transparent" />
          <p className="text-[12px] text-zinc-400">正在读取账号状态…</p>
        </div>
      </main>
    )
  }

  if (!user) {
    return (
      <>
        <main className="relative flex min-w-0 flex-1 items-center justify-center bg-grid px-6">
          <div className="max-w-md space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-strong/15 text-brand">
              <Icon name="camera" size={22} strokeWidth={2} />
            </div>
            <h1 className="font-heading text-xl font-light tracking-wide text-zinc-200">
              手写笔记
            </h1>
            <p className="text-[12px] leading-5 text-zinc-400">
              拍下纸上的笔记，交给模型认字、纠错、分层，直接得到可编辑的电子版和一张思维导图。
              内容存进你的账号，手机和电脑看到的是同一份。
            </p>
            <Button size="sm" onClick={() => setAuthOpen(true)}>
              登录后开始
            </Button>
            <p className="text-[11px] text-zinc-500">手机号验证码登录，新号码自动注册</p>
          </div>
        </main>
        <AuthDialog
          open={authOpen}
          onClose={() => setAuthOpen(false)}
          onSuccess={(next) => {
            setUser(next)
            setAuthOpen(false)
            void loadNotes().catch((err) =>
              setError(err instanceof Error ? err.message : '读取笔记失败'),
            )
            void listVisionModels()
              .then((vision) => {
                setModels(vision)
                setModel(pickDefaultModel(vision))
              })
              .catch(() => {})
          }}
        />
      </>
    )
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
                {query ? `匹配 ${filtered.length} 篇` : `共 ${notes.length} 篇`}
              </span>

              <div className="relative min-w-[150px] max-w-[240px] flex-1">
                <Icon
                  name="search"
                  size={11}
                  strokeWidth={2.2}
                  className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-zinc-400"
                />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="搜索识别结果"
                  className="h-5 w-full rounded-2xl border border-zinc-700/70 bg-zinc-800/60 pl-6 pr-6 text-[12px] leading-none text-zinc-300 outline-none transition-colors placeholder:text-zinc-400 focus:border-brand/50"
                />
              </div>

              <select
                value={model}
                onChange={(event) => setModel(event.target.value)}
                aria-label="识别模型"
                className="h-5 shrink-0 rounded-2xl border border-zinc-700/70 bg-zinc-800/60 px-1.5 text-[11px] text-zinc-300 outline-none focus:border-brand/50"
              >
                {models.length === 0 && <option value="">加载模型…</option>}
                {models.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name ?? item.id}
                  </option>
                ))}
              </select>

              <div className="ml-auto flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={Boolean(busy)}
                  className="hit-24 relative shrink-0 whitespace-nowrap rounded bg-brand-strong px-2 py-0.5 text-[11px] text-white transition-colors hover:bg-brand disabled:opacity-50"
                >
                  {busy ? '处理中…' : '导入手写照片'}
                </button>
                <TipIcon
                  label="退出登录"
                  name="logout"
                  onClick={() => void handleSignOut()}
                />
                <TipIcon
                  label="收起工具栏"
                  name="chevronUp"
                  onClick={() => setToolbarOpen(false)}
                />
              </div>
            </div>
          </CollapsibleBar>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void handleFile(file)
          }}
        />

        {error && (
          <div className="absolute left-1/2 top-[calc(var(--top-bar-h,0px)+0.5rem)] z-30 w-[min(560px,90%)] -translate-x-1/2 rounded-xl border border-danger/30 bg-danger/15 px-3 py-1.5 text-[11px] text-danger backdrop-blur-sm">
            {error}
          </div>
        )}

        <div className="no-scrollbar h-full overflow-auto px-3 pb-3 pt-[calc(var(--top-bar-h,0px)+0.75rem)]">
          {filtered.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <div className="max-w-md space-y-2 p-8 text-center">
                <h1 className="text-2xl font-light tracking-wide text-zinc-300">
                  {query ? '没有结果' : '还没有手写笔记'}
                </h1>
                <p className="text-xs text-zinc-400">
                  {query
                    ? '换个关键词试试。'
                    : '点上方「导入手写照片」，选一张拍好的笔记图片开始。'}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid content-start grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2">
              {filtered.map((note) => {
                const active = selectedId === note.clientId
                const thumb = thumbs[note.images[0]?.key ?? '']
                return (
                  <button
                    key={note.clientId}
                    type="button"
                    onClick={() => setSelectedId(note.clientId)}
                    className={cn(
                      'group relative flex h-44 flex-col overflow-hidden rounded-2xl border-2 bg-zinc-900 text-left transition-[border-color,box-shadow,background-color]',
                      active
                        ? 'border-brand-hover shadow-lg shadow-brand/20'
                        : 'border-zinc-800 hover:border-zinc-700 hover:bg-zinc-800/50',
                    )}
                  >
                    <div className="relative h-20 w-full overflow-hidden bg-zinc-950/60">
                      {thumb ? (
                        <img src={thumb} alt="" className="h-full w-full object-cover opacity-80" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-zinc-600">
                          <Icon name="image" size={18} />
                        </div>
                      )}
                      <span
                        className={cn(
                          'absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-medium backdrop-blur-sm',
                          active ? 'bg-brand-strong/60 text-white' : 'bg-black/50 text-zinc-300',
                        )}
                      >
                        {note.status === 'edited' ? '已校对' : 'AI 识别'}
                      </span>
                    </div>

                    <div className="min-h-0 flex-1 px-3 pt-2">
                      <h3 className="line-clamp-1 font-heading text-[14px] leading-snug text-zinc-200">
                        {note.title}
                      </h3>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-zinc-400">
                        {note.markdown || '暂无内容'}
                      </p>
                    </div>

                    <div className="flex items-center justify-between px-3 pb-2 text-[10px] text-zinc-400">
                      <span className="tabular-nums">{note.markdown.length} 字</span>
                      <span className="tabular-nums">{formatTime(note.updatedAt)}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {busy && (
          <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-zinc-950/70 backdrop-blur-sm">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand border-t-transparent" />
            <p className="text-[12px] text-zinc-300">{busy.label}</p>
            <p className="text-[11px] tabular-nums text-zinc-500">
              {busy.progress > 0 ? `已输出 ${busy.progress} 字符` : '正在上传图片…'}
            </p>
          </div>
        )}
      </main>

      <FloatingPanel
        side="right"
        title="笔记详情"
        defaultOpen={false}
        autoOpenKey={selected?.clientId}
      >
        <div className="p-3">
          {selected ? (
            <div className="space-y-3">
              {cover && (
                <button
                  type="button"
                  onClick={() => window.open(cover, '_blank')}
                  className="block w-full overflow-hidden rounded-2xl border border-zinc-800"
                >
                  <img src={cover} alt="手写原图" className="max-h-44 w-full object-cover" />
                </button>
              )}

              <div className="rounded-2xl border border-zinc-800 bg-zinc-800/40 p-3">
                <h3 className="font-heading text-[15px] leading-snug text-zinc-200">
                  {selected.title}
                </h3>
                <p className="no-scrollbar mt-2 max-h-52 overflow-auto whitespace-pre-wrap text-[12px] leading-5 text-zinc-400">
                  {selected.markdown || '暂无内容'}
                </p>
              </div>

              <InfoSection title="信息">
                <InfoRow label="更新时间" value={formatTime(selected.updatedAt)} />
                <InfoRow label="字符数" value={String(selected.markdown.length)} />
                <InfoRow label="导图节点" value={String(countNodes(selected.outline))} />
              </InfoSection>

              <div className="flex flex-wrap gap-2 pt-0.5">
                <Button size="sm" variant="outline" onClick={() => setMapOpen(true)}>
                  <Icon name="map" size={12} strokeWidth={2.2} />
                  思维导图
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditTitle(selected.title)
                    setEditBody(selected.markdown)
                    setEditOpen(true)
                  }}
                >
                  编辑
                </Button>
                <Button size="sm" variant="danger" onClick={() => void removeNote(selected)}>
                  删除
                </Button>
              </div>
            </div>
          ) : (
            <p className="mt-8 text-center text-xs text-zinc-400">选一篇笔记查看详情</p>
          )}
        </div>
      </FloatingPanel>

      <RecognizeDialog
        key={draft?.preview ?? 'empty'}
        open={Boolean(draft)}
        previewUrl={draft?.preview ?? ''}
        draft={draft?.value ?? null}
        saving={saving}
        onCancel={() => {
          if (draft) URL.revokeObjectURL(draft.preview)
          setDraft(null)
        }}
        onSave={(value) => void commitDraft(value)}
      />

      <Dialog
        open={mapOpen && Boolean(selected)}
        onClose={() => setMapOpen(false)}
        title={selected?.title ?? '思维导图'}
        description="点节点收起分支，滚轮缩放，拖动平移。"
        className="max-w-[1180px] w-[96vw]"
        footer={
          <Button size="sm" variant="outline" onClick={() => setMapOpen(false)}>
            关闭
          </Button>
        }
      >
        <div className="h-[66vh] overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/40">
          {selected && <MindMap root={selected.outline} />}
        </div>
      </Dialog>

      <Dialog
        open={editOpen && Boolean(selected)}
        onClose={() => setEditOpen(false)}
        title="编辑笔记"
        description="改完保存会按新内容重算思维导图。"
        className="max-w-[720px] w-[92vw]"
        footer={
          <>
            <Button size="sm" variant="outline" onClick={() => setEditOpen(false)}>
              取消
            </Button>
            <Button size="sm" onClick={() => void commitEdit()} disabled={saving || !editTitle.trim()}>
              {saving ? '保存中…' : '保存'}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Input value={editTitle} onChange={(event) => setEditTitle(event.target.value)} placeholder="标题" />
          <Textarea
            value={editBody}
            onChange={(event) => setEditBody(event.target.value)}
            className="min-h-[46vh] resize-none font-mono text-[12px] leading-5"
            placeholder="正文"
          />
        </div>
      </Dialog>
    </>
  )
}

function TipIcon({
  label,
  name,
  onClick,
}: {
  label: string
  name: 'logout' | 'chevronUp'
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-6 w-6 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
    >
      <Icon name={name} size={13} strokeWidth={2.4} />
    </button>
  )
}

import { useState } from 'react'
import { Button } from '../../components/ui/button'
import { Dialog } from '../../components/ui/dialog'
import { Input, Textarea } from '../../components/ui/input'
import type { ScanDraft } from '../../types'

/**
 * 识别结果审阅。
 *
 * 手写识别的意义不是「一键全自动」，而是把人从抄写里解放出来、同时保留复核权。
 * 所以这里左边永远摆着原图：模型看错的地方，用户扫一眼就能发现。
 */
export function RecognizeDialog({
  open,
  previewUrl,
  draft,
  saving,
  onCancel,
  onSave,
}: {
  open: boolean
  previewUrl: string
  draft: ScanDraft | null
  saving: boolean
  onCancel: () => void
  onSave: (value: { title: string; markdown: string }) => void
}) {
  const [title, setTitle] = useState(draft?.title ?? '')
  const [markdown, setMarkdown] = useState(draft?.markdown ?? '')
  const [tab, setTab] = useState<'text' | 'raw'>('text')

  if (!draft) return null

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title="确认识别结果"
      description="对照左边的原图核对一遍，改掉模型认错的字，再保存。"
      className="max-w-[920px] w-[94vw]"
      footer={
        <>
          <span className="mr-auto text-[11px] text-zinc-400">
            {markdown.length} 字 · {draft.warnings.length > 0 ? `${draft.warnings.length} 处待确认` : '无告警'}
          </span>
          <Button size="sm" variant="outline" onClick={onCancel} disabled={saving}>
            丢弃
          </Button>
          <Button size="sm" onClick={() => onSave({ title: title.trim(), markdown })} disabled={saving || !title.trim()}>
            {saving ? '保存中…' : '保存为笔记'}
          </Button>
        </>
      }
    >
      <div className="grid max-h-[68vh] grid-cols-1 gap-3 md:grid-cols-[1fr_1.15fr]">
        <div className="flex min-h-[220px] flex-col gap-1.5">
          <span className="text-[11px] text-zinc-400">原图</span>
          <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-zinc-800 bg-zinc-950/60">
            <img src={previewUrl} alt="手写笔记原图" className="w-full object-contain" />
          </div>
        </div>

        <div className="flex min-h-0 flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-zinc-400">
              {tab === 'text' ? '电子版' : '模型原始输出'}
            </span>
            <button
              type="button"
              onClick={() => setTab(tab === 'text' ? 'raw' : 'text')}
              className="press-row rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              {tab === 'text' ? '看原始输出' : '回到电子版'}
            </button>
          </div>

          {tab === 'text' ? (
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="标题"
              />
              <Textarea
                value={markdown}
                onChange={(event) => setMarkdown(event.target.value)}
                className="min-h-0 flex-1 resize-none font-mono text-[12px] leading-5"
                placeholder="识别出的正文"
              />
            </div>
          ) : (
            <pre className="no-scrollbar min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-2xl border border-zinc-800 bg-zinc-950/60 p-2.5 text-[11px] leading-4 text-zinc-400">
              {draft.rawText}
            </pre>
          )}

          {draft.warnings.length > 0 && (
            <ul className="space-y-1 rounded-xl bg-warning/10 px-2.5 py-1.5">
              {draft.warnings.map((warning, index) => (
                <li key={index} className="text-[11px] leading-4 text-warning">
                  · {warning}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  )
}

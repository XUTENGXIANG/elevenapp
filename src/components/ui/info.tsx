import type { ReactNode } from 'react'

/* 右侧详情面板的分区样式，取自 ImageFilter 的 EXIF 面板：
   10px 大写分区标题 + 11px 的 label/value 行。 */
export function InfoSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
        {title}
      </h3>
      <div className="space-y-1 text-[12px]">{children}</div>
    </section>
  )
}

export function InfoRow({ label, value }: { label: string; value?: string }) {
  if (value === undefined || value === '') return null
  return (
    <div className="flex justify-between gap-2">
      <span className="flex-shrink-0 text-zinc-400">{label}</span>
      <span className="truncate text-right text-zinc-300">{value}</span>
    </div>
  )
}

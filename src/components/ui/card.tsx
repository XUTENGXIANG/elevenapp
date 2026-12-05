import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

/* 面板/卡片的基础材质：实色 zinc-900 + 细描边 + rounded-2xl（与 ImageFilter 一致） */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-zinc-800 bg-zinc-900 transition-colors dark:border-white/[0.08]',
        className,
      )}
      {...props}
    />
  )
}

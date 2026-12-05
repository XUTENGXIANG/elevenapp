import { useEffect, useId, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/utils'
import { Icon } from './icon'

/**
 * 简易模态框，造型对齐 ImageFilter 的 shadcn Dialog：
 * 居中、rounded-2xl、popover 底色、ring 描边，底部操作区带分隔线。
 * 关闭方式：右上角按钮、Esc、点击遮罩。
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  footer,
  className,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  footer?: ReactNode
  className?: string
  children: ReactNode
}) {
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    if (!open) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div
      className="dialog-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className={cn(
          'dialog-pop relative grid w-full max-w-[460px] gap-4 rounded-2xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 shadow-2xl outline-none',
          className,
        )}
      >
        <div className="flex flex-col gap-2 pr-8">
          <h2 id={titleId} className="font-heading text-base font-medium leading-none">
            {title}
          </h2>
          {description && (
            <p id={descriptionId} className="text-[12px] leading-5 text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        <button
          type="button"
          aria-label="关闭"
          onClick={onClose}
          className="absolute right-2 top-2 z-30 flex h-7 w-7 items-center justify-center rounded-2xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Icon name="close" size={14} strokeWidth={2.2} />
        </button>
        {children}
        {footer && (
          <div className="-mx-4 -mb-4 flex items-center justify-end gap-2 rounded-b-2xl border-t bg-muted/50 p-4">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

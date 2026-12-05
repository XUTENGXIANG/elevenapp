import React, { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const MEANINGFUL_TEXT = /[\p{L}\p{N}]/u

function hasMeaningfulText(node: ReactNode): boolean {
  let found = false
  React.Children.forEach(node, (child) => {
    if (found || child === null || child === undefined || typeof child === 'boolean') return
    if (typeof child === 'string' || typeof child === 'number') {
      if (MEANINGFUL_TEXT.test(String(child))) found = true
      return
    }
    if (React.isValidElement(child)) {
      found = hasMeaningfulText((child.props as { children?: ReactNode }).children)
    }
  })
  return found
}

/**
 * 圆角 tooltip。图标按钮没有可见文字，tooltip 文案同时补成 aria-label；
 * 有可见文本的控件不覆盖 aria-label，避免违反 Label in Name。
 * 气泡通过 portal 挂到 body，不会被面板的 overflow 裁掉。
 */
export function Tip({
  label,
  children,
  className = '',
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  const anchorRef = useRef<HTMLSpanElement>(null)
  const tipRef = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  let trigger = children
  if (React.isValidElement(children)) {
    const childProps = children.props as { children?: ReactNode; 'aria-label'?: string }
    if (!childProps['aria-label'] && !hasMeaningfulText(childProps.children)) {
      trigger = React.cloneElement(children as React.ReactElement<{ 'aria-label'?: string }>, {
        'aria-label': label,
      })
    }
  }

  const show = () => {
    const rect = anchorRef.current?.getBoundingClientRect()
    if (!rect) return
    setPos({ top: rect.bottom + 8, left: rect.left + rect.width / 2 })
  }
  const hide = () => setPos(null)

  useLayoutEffect(() => {
    if (!pos || !tipRef.current) return
    const half = tipRef.current.offsetWidth / 2
    const left = Math.min(Math.max(pos.left, half + 8), window.innerWidth - half - 8)
    if (left !== pos.left) tipRef.current.style.left = `${left}px`
  }, [pos])

  return (
    <>
      <span
        ref={anchorRef}
        className={`tooltip-wrap ${className}`}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={(event) => {
          if ((event.target as HTMLElement).matches(':focus-visible')) show()
        }}
        onBlur={hide}
      >
        {trigger}
      </span>
      {pos
        ? createPortal(
            <span
              ref={tipRef}
              aria-hidden="true"
              className="tooltip"
              style={{ top: pos.top, left: pos.left }}
            >
              {label}
            </span>,
            document.body,
          )
        : null}
    </>
  )
}

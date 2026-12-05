import type { ReactNode } from 'react'

/**
 * 就地展开/收起：grid-template-rows 0fr ↔ 1fr + 透明度。
 * 内容常驻挂载（高度过渡需要），收起时用 inert + aria-hidden 移出交互与无障碍树。
 */
export function Collapse({
  open,
  className = '',
  durationMs = 200,
  children,
}: {
  open: boolean
  className?: string
  durationMs?: number
  children: ReactNode
}) {
  return (
    <div
      className="grid"
      style={{
        gridTemplateRows: open ? '1fr' : '0fr',
        transition: `grid-template-rows ${durationMs}ms ease-in-out`,
      }}
    >
      <div
        className={`min-h-0 overflow-hidden transition-opacity duration-200 ${
          open ? 'opacity-100' : 'opacity-0'
        }`}
        inert={!open}
        aria-hidden={!open}
      >
        <div className={className}>{children}</div>
      </div>
    </div>
  )
}

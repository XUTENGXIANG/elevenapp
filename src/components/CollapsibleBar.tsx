import { useEffect, useRef, type ReactNode } from 'react'
import { Collapse } from './Collapse'
import { LiquidGlass } from './ui/liquid-glass'
import { Icon } from './ui/icon'
import { Tip } from './Tip'

/**
 * 浮在内容之上的可折叠圆角条（顶部工具栏）。
 * 自身高度写入 --top-bar-h / --bottom-bar-h，供滚动容器留出内边距，
 * 这样内容从条下方滚过时，首行/末行仍然滚得出来。
 */
export function CollapsibleBar({
  align,
  expanded,
  onToggle,
  collapseInside = false,
  children,
}: {
  align: 'top' | 'bottom'
  expanded: boolean
  onToggle: () => void
  collapseInside?: boolean
  children: ReactNode
}) {
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const varName = align === 'top' ? '--top-bar-h' : '--bottom-bar-h'
    const write = () => {
      document.documentElement.style.setProperty(
        varName,
        `${el.getBoundingClientRect().height}px`,
      )
    }
    write()
    const observer = new ResizeObserver(write)
    observer.observe(el)
    return () => {
      observer.disconnect()
      document.documentElement.style.removeProperty(varName)
    }
  }, [align])

  const toggleIcon = (
    <Icon
      name={align === 'top' ? (expanded ? 'chevronUp' : 'chevronDown') : expanded ? 'chevronDown' : 'chevronUp'}
      size={14}
      strokeWidth={2.4}
    />
  )

  return (
    <div
      ref={rootRef}
      className={`relative z-40 flex flex-shrink-0 gap-2 px-3 ${
        align === 'top' ? 'items-start pt-2' : 'items-end pb-2'
      }`}
    >
      <div className="relative min-w-0 flex-1">
        {/* 投影单独一层：Collapse 内部 overflow-hidden，挂在玻璃上会被裁掉 */}
        <div
          aria-hidden="true"
          className={`glass-shadow pointer-events-none absolute inset-3 rounded-2xl transition-opacity duration-200 ${
            expanded ? 'opacity-100' : 'opacity-0'
          }`}
        />
        <div className="relative">
          <Collapse
            open={expanded}
            durationMs={300}
            className={`relative ${expanded ? 'p-3' : 'p-0'} transition-[padding] duration-200`}
          >
            <LiquidGlass
              radius={16}
              refract={22}
              strength={0.65}
              className="glass-surface border border-zinc-800 transition-colors duration-200 dark:border-white/[0.08]"
            >
              {children}
            </LiquidGlass>
          </Collapse>
        </div>
      </div>
      {(!collapseInside || !expanded) && (
        <Tip label={expanded ? '收起' : '展开'} className="flex flex-shrink-0 items-center">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900/80 text-zinc-500 shadow-lg shadow-black/30 transition-colors hover:bg-zinc-800 hover:text-zinc-300 dark:border-white/[0.08]"
          >
            {toggleIcon}
          </button>
        </Tip>
      )}
    </div>
  )
}

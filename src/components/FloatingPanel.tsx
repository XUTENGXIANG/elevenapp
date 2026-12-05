import { useEffect, useState, type ReactNode } from 'react'
import { LiquidGlass } from './ui/liquid-glass'
import { Icon } from './ui/icon'
import { Tip } from './Tip'

interface Props {
  side: 'left' | 'right'
  title?: string
  defaultOpen?: boolean
  /** 该值变化时自动展开面板（用于选中条目后弹出详情） */
  autoOpenKey?: string
  /** 固定在面板底部、不随内容滚动的区域 */
  footer?: ReactNode
  children: ReactNode
}

/**
 * 三栏布局里的浮动面板：宽 256px，收起后只留 24px 的槽位。
 * 面板本体是实色 zinc-900 + rounded-2xl，与 ImageFilter 的设备栏/详情栏同款。
 * 收起态在槽位与内容区的接缝处显示一枚 32px 圆形悬浮按钮（比槽位宽，向内容区溢出），
 * 因此父级不能设 overflow-hidden，否则圆会被裁掉。
 */
export function FloatingPanel({
  side,
  title,
  defaultOpen = true,
  autoOpenKey,
  footer,
  children,
}: Props) {
  const [open, setOpen] = useState(defaultOpen)
  const isLeft = side === 'left'

  useEffect(() => {
    if (autoOpenKey) setOpen(true)
  }, [autoOpenKey])

  return (
    <div
      className={`relative z-40 flex flex-shrink-0 flex-col self-stretch transition-[width] duration-300 ease-in-out ${
        open ? 'w-64' : 'w-6'
      }`}
    >
      {/* 投影单独一层，放在被裁剪的容器外面，否则 12px 内边距会把阴影切掉 */}
      <div
        aria-hidden="true"
        className={`glass-shadow pointer-events-none absolute inset-3 rounded-2xl transition-opacity duration-200 ${
          open ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        className={`relative flex min-h-0 flex-1 overflow-hidden ${isLeft ? 'justify-start' : 'justify-end'}`}
      >
        <div
          className={`relative h-full w-64 p-3 transition-opacity duration-200 ${
            open ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
          inert={!open}
          aria-hidden={!open}
        >
          <LiquidGlass
            radius={16}
            refract={26}
            strength={0.7}
            className="relative z-20 flex h-full flex-col border border-zinc-800 glass-surface transition-colors duration-200 dark:border-white/[0.08]"
          >
            <div className="flex flex-shrink-0 items-center justify-between border-b border-zinc-800/60 px-3 py-2.5 dark:border-white/[0.06]">
              <span className="text-[11px] font-medium tracking-[0.08em] text-zinc-400">
                {title}
              </span>
              <Tip label="收起面板">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="flex h-6 w-6 items-center justify-center rounded-2xl text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
                >
                  <Icon
                    name={isLeft ? 'chevronLeft' : 'chevronRight'}
                    size={12}
                    strokeWidth={2.6}
                  />
                </button>
              </Tip>
            </div>
            <div className="no-scrollbar min-h-0 flex-1 overflow-auto">{children}</div>
            {footer && <div className="flex-shrink-0">{footer}</div>}
          </LiquidGlass>
        </div>
      </div>
      {!open && (
        <Tip
          label="展开面板"
          className={`absolute top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center ${
            isLeft ? 'right-0 translate-x-1/2' : 'left-0 -translate-x-1/2'
          }`}
        >
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-zinc-500 shadow-lg shadow-black/25 transition-[background-color,color,transform,box-shadow] duration-200 hover:scale-105 hover:bg-zinc-800 hover:text-zinc-200 hover:shadow-xl hover:shadow-black/30 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 dark:border-white/[0.08]"
          >
            <Icon
              name={isLeft ? 'chevronRight' : 'chevronLeft'}
              size={13}
              strokeWidth={2.6}
            />
          </button>
        </Tip>
      )}
    </div>
  )
}

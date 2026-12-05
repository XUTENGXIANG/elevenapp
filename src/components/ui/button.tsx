import type { ButtonHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

type Variant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger'
type Size = 'default' | 'sm' | 'xs' | 'icon' | 'icon-sm' | 'icon-xs'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
}

/* 造型对齐 A:/tenent 的 shadcn base-nova 按钮：
   rounded-2xl、h-8、focus ring、按下位移 1px。 */
const base =
  'group/button inline-flex shrink-0 items-center justify-center rounded-2xl border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,transform] outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0'

const variants: Record<Variant, string> = {
  primary:
    'bg-brand-strong text-white shadow-sm shadow-black/20 hover:bg-brand focus-visible:ring-brand/40',
  secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
  outline:
    'border-border bg-transparent hover:bg-muted hover:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50',
  ghost: 'hover:bg-muted hover:text-foreground dark:hover:bg-muted/50',
  danger:
    'bg-danger/10 text-danger hover:bg-danger/20 focus-visible:border-danger/40 focus-visible:ring-danger/20',
}

const sizes: Record<Size, string> = {
  default: 'h-8 gap-1.5 px-2.5',
  sm: 'h-7 gap-1 px-2.5 text-[0.8rem]',
  xs: 'h-6 gap-1 px-2 text-xs',
  icon: 'size-8',
  'icon-sm': 'size-7',
  'icon-xs': 'size-6',
}

export function Button({
  className,
  variant = 'primary',
  size = 'default',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(base, variants[variant], sizes[size], className)}
      {...props}
    />
  )
}

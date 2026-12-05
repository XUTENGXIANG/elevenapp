import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '../../lib/utils'
import type { OutlineNode } from '../../types'

const ROW_H = 38
const V_GAP = 6
const H_GAP = 58
const NODE_H = 26
const FONT = 12
const PAD_X = 11
const MIN_W = 46
const MAX_W = 210

interface Placed {
  id: string
  text: string
  depth: number
  x: number
  y: number
  w: number
  hasChildren: boolean
  collapsed: boolean
  children: Placed[]
}

/** 中日韩字符按全宽算，其余按 0.56 倍宽，避免引第三方文本测量方案 */
function measureNodeWidth(text: string): number {
  let width = 0
  for (const ch of text) {
    width += /[\u2e80-\u9fff\uff00-\uffef\u3000-\u303f]/.test(ch) ? FONT : FONT * 0.56
  }
  return Math.max(MIN_W, Math.min(MAX_W, Math.ceil(width) + PAD_X * 2))
}

function buildTree(node: OutlineNode, depth: number, collapsed: Set<string>): Placed {
  const isCollapsed = collapsed.has(node.id)
  const children = isCollapsed
    ? []
    : node.children.map((child) => buildTree(child, depth + 1, collapsed))
  return {
    id: node.id,
    text: node.text,
    depth,
    x: 0,
    y: 0,
    w: measureNodeWidth(node.text),
    hasChildren: node.children.length > 0,
    collapsed: isCollapsed,
    children,
  }
}

function subtreeHeight(node: Placed): number {
  if (node.children.length === 0) return ROW_H
  let total = 0
  node.children.forEach((child, index) => {
    total += subtreeHeight(child) + (index > 0 ? V_GAP : 0)
  })
  return Math.max(ROW_H, total)
}

/** 后序遍历：叶子按顺序占行，父节点垂直居中于子节点区间 */
function placeVertical(node: Placed, top: number): number {
  if (node.children.length === 0) {
    node.y = top + ROW_H / 2
    return top + ROW_H
  }
  let cursor = top
  node.children.forEach((child, index) => {
    if (index > 0) cursor += V_GAP
    cursor = placeVertical(child, cursor)
  })
  node.y = (node.children[0].y + node.children[node.children.length - 1].y) / 2
  return cursor
}

function collectByDepth(node: Placed, buckets: Map<number, number>, skipRoot = true) {
  if (!skipRoot || node.depth > 0) {
    buckets.set(node.depth, Math.max(buckets.get(node.depth) ?? 0, node.w))
  }
  node.children.forEach((child) => collectByDepth(child, buckets, skipRoot))
}

function flatten(node: Placed, out: Placed[] = []): Placed[] {
  out.push(node)
  node.children.forEach((child) => flatten(child, out))
  return out
}

function Curve({ from, to }: { from: Placed; to: Placed }) {
  const isRight = to.x > from.x
  const x1 = isRight ? from.x + from.w : from.x
  const y1 = from.y
  const x2 = isRight ? to.x : to.x + to.w
  const y2 = to.y
  const mid = (x1 + x2) / 2
  return (
    <path
      d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`}
      fill="none"
      className="stroke-zinc-600/70 dark:stroke-white/15"
      strokeWidth={1.2}
      strokeLinecap="round"
    />
  )
}

export function MindMap({ root, className }: { root: OutlineNode; className?: string }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  // 换了另一份笔记就重置视图，否则会停在上一张图的缩放位置上
  useEffect(() => {
    setCollapsed(new Set())
    setScale(1)
    setOffset({ x: 0, y: 0 })
  }, [root.id])

  const layout = useMemo(() => {
    const tree = buildTree(root, 0, collapsed)
    const children = tree.children

    // 根的直接子节点平分左右：前一半走右侧（阅读主线），后一半镜像到左侧
    const rightCount = Math.ceil(children.length / 2)
    const right = children.slice(0, rightCount)
    const left = children.slice(rightCount)

    const rightHeight = right.reduce((sum, node, index) => sum + subtreeHeight(node) + (index > 0 ? V_GAP : 0), 0)
    const leftHeight = left.reduce((sum, node, index) => sum + subtreeHeight(node) + (index > 0 ? V_GAP : 0), 0)

    let cursor = -rightHeight / 2
    right.forEach((node) => {
      cursor = placeVertical(node, cursor) + V_GAP
    })
    cursor = -leftHeight / 2
    left.forEach((node) => {
      cursor = placeVertical(node, cursor) + V_GAP
    })

    tree.y = 0

    // 每层取左右两侧的最大节点宽度，让同一层的列对齐
    const buckets = new Map<number, number>()
    collectByDepth(tree, buckets)
    const maxDepth = Math.max(0, ...Array.from(buckets.keys()), ...flatten(tree).map((n) => n.depth))

    const offsets: number[] = [-tree.w / 2]
    let edge = tree.w / 2 + H_GAP
    offsets[1] = edge
    for (let depth = 1; depth < maxDepth; depth += 1) {
      edge += (buckets.get(depth) ?? 0) + H_GAP
      offsets[depth + 1] = edge
    }

    const applyX = (node: Placed, side: 1 | -1) => {
      if (node.depth === 0) {
        node.x = -node.w / 2
      } else if (side === 1) {
        node.x = offsets[Math.min(node.depth, offsets.length - 1)]
      } else {
        node.x = -offsets[Math.min(node.depth, offsets.length - 1)] - node.w
      }
      node.children.forEach((child) => applyX(child, side))
    }

    right.forEach((node) => applyX(node, 1))
    left.forEach((node) => applyX(node, -1))

    const all = flatten(tree)
    const minX = Math.min(...all.map((n) => n.x))
    const maxX = Math.max(...all.map((n) => n.x + n.w))
    const minY = Math.min(...all.map((n) => n.y - NODE_H / 2))
    const maxY = Math.max(...all.map((n) => n.y + NODE_H / 2))

    return { tree, all, bounds: { minX, maxX, minY, maxY } }
  }, [root, collapsed])

  const padding = 40
  const boxW = Math.max(240, layout.bounds.maxX - layout.bounds.minX) + padding * 2
  const boxH = Math.max(160, layout.bounds.maxY - layout.bounds.minY) + padding * 2

  const toggle = useCallback((id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const onWheel = useCallback((event: React.WheelEvent) => {
    event.preventDefault()
    setScale((prev) => Math.min(2.2, Math.max(0.45, prev - event.deltaY * 0.0012)))
  }, [])

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return
    dragRef.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y }
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag) return
    setOffset({ x: drag.ox + (event.clientX - drag.x), y: drag.oy + (event.clientY - drag.y) })
  }

  const onPointerUp = (event: React.PointerEvent) => {
    dragRef.current = null
    ;(event.currentTarget as Element).releasePointerCapture?.(event.pointerId)
  }

  return (
    <div
      ref={wrapRef}
      className={cn('relative h-full w-full select-none overflow-hidden', className)}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      style={{ cursor: dragRef.current ? 'grabbing' : 'grab', touchAction: 'none' }}
    >
      <div
        className="absolute left-1/2 top-1/2"
        style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
      >
        {/* 按内容实际像素渲染，不做 viewBox 自适应缩放：
            自适应会把 12px 的字压到 9px 以下，中文小字会糊。超出视口就拖。 */}
        <svg
          width={boxW}
          height={boxH}
          viewBox={`${layout.bounds.minX - padding} ${layout.bounds.minY - padding} ${boxW} ${boxH}`}
          style={{ display: 'block', marginLeft: -boxW / 2, marginTop: -boxH / 2 }}
          role="img"
          aria-label={`思维导图：${root.text}`}
        >
          {layout.all.map((node) =>
            node.children.map((child) => <Curve key={`${node.id}-${child.id}`} from={node} to={child} />),
          )}

          {layout.all.map((node) => {
            const isRoot = node.depth === 0
            return (
              <g
                key={node.id}
                transform={`translate(${node.x} ${node.y - NODE_H / 2})`}
                className="cursor-pointer"
                onClick={(event) => {
                  event.stopPropagation()
                  if (node.hasChildren) toggle(node.id)
                }}
              >
                <rect
                  width={node.w}
                  height={NODE_H}
                  rx={isRoot ? 13 : 9}
                  className={cn(
                    isRoot
                      ? 'fill-emerald-500/20 stroke-emerald-400/60'
                      : node.collapsed
                        ? 'fill-zinc-800/80 stroke-zinc-600/70'
                        : 'fill-zinc-900/80 stroke-zinc-700/70',
                  )}
                  strokeWidth={1}
                />
                <text
                  x={PAD_X}
                  y={NODE_H / 2 + 4}
                  className={cn(
                    isRoot ? 'fill-zinc-100 font-medium' : 'fill-zinc-300',
                  )}
                  style={{ fontSize: FONT, fontFamily: 'var(--app-font-sans)' }}
                >
                  {isRoot
                    ? node.text
                    : node.text.length > 16
                      ? `${node.text.slice(0, 15)}…`
                      : node.text}
                </text>
                {node.hasChildren && (
                  <circle
                    cx={node.w + 1}
                    cy={NODE_H / 2}
                    r={5}
                    className={cn(
                      node.collapsed
                        ? 'fill-zinc-500 stroke-zinc-800'
                        : 'fill-emerald-400/90 stroke-emerald-600/40',
                    )}
                    strokeWidth={1.2}
                  />
                )}
              </g>
            )
          })}
        </svg>
      </div>

      <div className="pointer-events-none absolute bottom-2 left-2 rounded-lg bg-black/40 px-2 py-1 text-[11px] text-zinc-400 backdrop-blur-sm">
        滚轮缩放 · 拖拽平移 · 点节点折叠
      </div>

      <button
        type="button"
        onClick={() => {
          setScale(1)
          setOffset({ x: 0, y: 0 })
        }}
        className="press-row absolute bottom-2 right-2 rounded-lg bg-black/40 px-2 py-1 text-[11px] text-zinc-300 backdrop-blur-sm hover:text-white"
      >
        重置视图
      </button>
    </div>
  )
}

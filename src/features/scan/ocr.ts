import { cloud } from '../../lib/cloud'
import { describeCloudError } from '../../lib/cloud'
import { resolvePrompt } from '../../lib/prompts'
import type { OutlineNode, ScanDraft } from '../../types'

/** 长边压到 1600 足够模型看清字迹与层级，再大只是烧 token */
const MAX_EDGE = 1600
const JPEG_QUALITY = 0.82


let cachedModels: Array<{ id: string; name?: string; supportsImages?: boolean }> | null = null

/** 拉取可用的多模态模型，供界面下拉选择 */
export async function listVisionModels() {
  if (cachedModels) return cachedModels
  const models = await cloud.llm.models.list()
  const usable = models
    .filter((model) => model.supportsImages !== false && model.disabled !== true)
    .map((model) => ({ id: model.id, name: model.name, supportsImages: model.supportsImages }))
  cachedModels = usable
  return usable
}

/** 默认模型：优先挑一个明确声明支持图片的，其次退回 auto */
export function pickDefaultModel(models: Array<{ id: string; supportsImages?: boolean }>): string {
  return models.find((m) => m.supportsImages === true && m.id !== 'auto')?.id ?? models[0]?.id ?? 'auto'
}

/**
 * 压缩图片。
 *
 * 手机原图动辄 5–8MB、4000px 长边，直接喂给模型既慢又贵，而且识别精度并不会更高。
 * 统一缩到长边 1600 并转 JPEG，纸面文字在这个尺寸下足够清晰。
 */
export async function compressImage(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前环境无法处理图片')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close?.()

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('图片压缩失败'))),
      'image/jpeg',
      JPEG_QUALITY,
    )
  })
  return { blob, width, height }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(blob)
  })
}

let outlineSeq = 0
function nextId(): string {
  outlineSeq += 1
  return `n${outlineSeq}`
}

/** 模型只给 text / children，id 由前端补齐，保证 React key 稳定 */
function normalizeOutline(raw: unknown, fallbackText: string): OutlineNode {
  if (!raw || typeof raw !== 'object') {
    return { id: nextId(), text: fallbackText, children: [] }
  }
  const node = raw as { text?: unknown; children?: unknown }
  const text = typeof node.text === 'string' && node.text.trim() ? node.text.trim() : fallbackText
  const children = Array.isArray(node.children)
    ? node.children.slice(0, 40).map((child) => normalizeOutline(child, '…'))
    : []
  return { id: nextId(), text, children }
}

/** 从 markdown 兜底推导大纲：模型 JSON 崩了也不至于没有导图 */
export function outlineFromMarkdown(markdown: string, title: string): OutlineNode {
  const root: OutlineNode = { id: 'root', text: title, children: [] }
  const stack: Array<{ level: number; node: OutlineNode }> = [{ level: 0, node: root }]

  for (const line of markdown.split('\n')) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line.trim())
    const bullet = /^([-*+]|\d+[.、)])\s+(.*)$/.exec(line.replace(/^\s+/, ''))
    const indentMatch = /^(\s*)/.exec(line)
    const indent = indentMatch ? Math.floor(indentMatch[1].replace(/\t/g, '  ').length / 2) : 0

    let text = ''
    let level = 0

    if (heading) {
      level = heading[1].length
      text = heading[2].trim()
    } else if (bullet) {
      level = 10 + indent
      text = bullet[2].trim()
    } else if (line.trim()) {
      level = 10 + indent
      text = line.trim()
    } else {
      continue
    }

    if (!text) continue
    while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop()
    const parent = stack[stack.length - 1].node
    const node: OutlineNode = { id: nextId(), text: text.replace(/[*`]/g, '').slice(0, 40), children: [] }
    parent.children.push(node)
    stack.push({ level, node })
  }

  return root
}

function extractJsonString(raw: string): string {
  const trimmed = raw.trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed)
  const body = fenced ? fenced[1].trim() : trimmed
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return body
  return body.slice(start, end + 1)
}

export interface RecognizeOptions {
  model: string
  signal?: AbortSignal
  onProgress?: (chars: number) => void
}

/**
 * 识别一张手写笔记。
 *
 * 一步到位：图片直接交给多模态模型，让它同时完成「认字 + 纠错 + 结构化 + 出大纲」。
 * 不走 OCR 再清洗的两段式——传统 OCR 读不懂手写的层级、箭头和圈框，那才是笔记的信息量所在。
 *
 * 提示词、温度、输出格式都从提示词中心取（云端可改，不用发版）。取不到时
 * `resolvePrompt` 会自己回退到缓存或内置版本，这里不处理失败分支。
 */
export async function recognizeHandwriting(
  image: Blob,
  options: RecognizeOptions,
): Promise<ScanDraft> {
  const prompt = await resolvePrompt('scan.handwriting')
  const dataUrl = await blobToDataUrl(image)

  let buffer = ''
  let finishReason: string | null = null

  const stream = await cloud.llm.chat.completions.create({
    model: options.model,
    messages: [
      { role: 'system', content: prompt.system },
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt.user },
          { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } },
        ],
      },
    ],
    stream: true,
    temperature: prompt.temperature,
    response_format: { type: prompt.responseFormat },
    signal: options.signal,
  })

  for await (const chunk of stream) {
    const choice = chunk.choices?.[0]
    const delta = choice?.delta?.content
    if (delta) {
      buffer += delta
      options.onProgress?.(buffer.length)
    }
    if (choice?.finish_reason) finishReason = choice.finish_reason
  }

  if (!buffer.trim()) throw new Error('模型没有返回内容，换一张更清晰的照片试试')

  let parsed: {
    title?: unknown
    markdown?: unknown
    outline?: unknown
    warnings?: unknown
  } = {}

  try {
    parsed = JSON.parse(extractJsonString(buffer)) as typeof parsed
  } catch {
    // JSON 崩了就退回纯文本：至少 markdown 不丢，大纲从正文推导
    const text = extractJsonString(buffer).replace(/```/g, '').trim()
    if (!text) throw new Error('识别结果无法解析，请重试')
    const title = text.split('\n').find((line) => line.trim())?.slice(0, 24) ?? '未命名笔记'
    return {
      title,
      markdown: text,
      outline: outlineFromMarkdown(text, title),
      rawText: buffer,
      warnings: ['模型输出不是合法 JSON，已退回纯文本，分层层级可能不准'],
    }
  }

  const markdown =
    typeof parsed.markdown === 'string' && parsed.markdown.trim() ? parsed.markdown.trim() : ''
  const title =
    typeof parsed.title === 'string' && parsed.title.trim()
      ? parsed.title.trim().slice(0, 40)
      : markdown.split('\n').find((line) => line.trim())?.replace(/^#+\s*/, '').slice(0, 24) ||
        '未命名笔记'

  const outline = parsed.outline
    ? normalizeOutline(parsed.outline, title)
    : outlineFromMarkdown(markdown, title)

  const warnings = Array.isArray(parsed.warnings)
    ? parsed.warnings.filter((item): item is string => typeof item === 'string').slice(0, 6)
    : []

  if (finishReason === 'length') {
    warnings.push('输出被长度截断，后半部分可能缺失')
  }

  return { title, markdown, outline, rawText: buffer, warnings }
}

/** 由已有正文重新生成大纲（用户手工改完内容后刷新导图） */
export function rebuildOutline(note: { title: string; markdown: string }): OutlineNode {
  return outlineFromMarkdown(note.markdown, note.title)
}

export { describeCloudError }

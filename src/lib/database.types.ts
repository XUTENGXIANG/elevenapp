import type { OutlineNode, ScanImage } from '../types'

/**
 * 提示词表：应用级配置，不是用户数据。
 * 主键是 (key, version)，同一场景靠 `active` 标记当前生效版本，历史版本留作回滚。
 * 客户端只有 SELECT（RLS 只放行 active = true），写入走管理通道。
 */
export interface PromptRow {
  key: string
  version: number
  system_prompt: string
  user_prompt: string
  /** numeric(3,2)，服务端返回的是字符串，读的时候要 parse */
  temperature: string | number
  response_format: string
  active: boolean
  note: string | null
  created_at: string
  updated_at: string
}

/**
 * 云数据库表结构（与 `scan_notes` 一一对应）。
 * 只用于给 SDK 提供类型，不做运行时校验——真正的约束在 PostgreSQL 和 RLS 上。
 */
export interface ScanNoteRow {
  client_id: string
  title: string
  markdown: string
  /** jsonb 列，形状不可信（历史默认值是 `[]`），读取时必须校验 */
  outline: unknown
  raw_text: string | null
  images: ScanImage[] | null
  status: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export interface ScanNoteInsert {
  client_id: string
  title: string
  markdown: string
  outline?: OutlineNode | null
  raw_text?: string | null
  images?: ScanImage[] | null
  status?: string | null
  updated_at?: string
  deleted_at?: string | null
}

export interface Database {
  public: {
    Tables: {
      scan_notes: {
        Row: ScanNoteRow
        Insert: ScanNoteInsert
        Update: Partial<ScanNoteInsert>
        Relationships: []
      }
      prompts: {
        Row: PromptRow
        /** 客户端不写这张表，保留类型只为满足 SDK 的泛型约束 */
        Insert: Omit<PromptRow, 'created_at' | 'updated_at'>
        Update: Partial<Omit<PromptRow, 'created_at' | 'updated_at'>>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

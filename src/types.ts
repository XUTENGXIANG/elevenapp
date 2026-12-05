export interface Note {
  id: string
  title: string
  content: string
  updated_at: number
}

export interface Todo {
  id: string
  title: string
  done: number
  created_at: number
}

/** 思维导图节点：树形结构，id 由前端补齐（模型只返回 text / children） */
export interface OutlineNode {
  id: string
  text: string
  children: OutlineNode[]
}

export interface ScanImage {
  /** 对象存储里的路径，形如 users/<uid>/scans/<uuid>.jpg */
  key: string
  name: string
  size: number
}

export type ScanStatus = 'recognized' | 'edited'

/** 一份手写笔记的电子版 */
export interface ScanNote {
  /** 前端生成的稳定标识，多端同步与去重都靠它，不用数据库自增主键 */
  clientId: string
  title: string
  /** 整理后的结构化正文 */
  markdown: string
  /** 思维导图数据源 */
  outline: OutlineNode
  /** 模型原始输出，便于回溯「它到底看到了什么」 */
  rawText: string
  images: ScanImage[]
  status: ScanStatus
  createdAt: number
  updatedAt: number
  deletedAt: number | null
}

/** 识别返回的草稿，尚未落库 */
export interface ScanDraft {
  title: string
  markdown: string
  outline: OutlineNode
  rawText: string
  warnings: string[]
}

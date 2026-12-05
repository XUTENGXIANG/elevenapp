import type { Note, Todo } from '../types'

export interface Store {
  init(): Promise<void>
  listNotes(): Promise<Note[]>
  upsertNote(note: Note): Promise<void>
  deleteNote(id: string): Promise<void>
  listTodos(): Promise<Todo[]>
  upsertTodo(todo: Todo): Promise<void>
  deleteTodo(id: string): Promise<void>
}

const DB_URL = 'sqlite:elevenapp.db'

interface SqlDatabase {
  select<T>(sql: string, params?: unknown[]): Promise<T>
  execute(sql: string, params?: unknown[]): Promise<unknown>
}

let dbPromise: Promise<SqlDatabase> | null = null

async function getDb(): Promise<SqlDatabase> {
  if (!dbPromise) {
    dbPromise = import('@tauri-apps/plugin-sql').then(
      (module) => module.default.load(DB_URL) as Promise<SqlDatabase>,
    )
  }
  return dbPromise
}

const tauriStore: Store = {
  async init() {
    await getDb()
  },
  async listNotes() {
    const db = await getDb()
    return db.select<Note[]>(
      'SELECT id, title, content, updated_at FROM notes ORDER BY updated_at DESC',
    )
  },
  async upsertNote(note) {
    const db = await getDb()
    await db.execute(
      `INSERT INTO notes (id, title, content, updated_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         content = excluded.content,
         updated_at = excluded.updated_at`,
      [note.id, note.title, note.content, note.updated_at],
    )
  },
  async deleteNote(id) {
    const db = await getDb()
    await db.execute('DELETE FROM notes WHERE id = $1', [id])
  },
  async listTodos() {
    const db = await getDb()
    return db.select<Todo[]>(
      'SELECT id, title, done, created_at FROM todos ORDER BY created_at DESC',
    )
  },
  async upsertTodo(todo) {
    const db = await getDb()
    await db.execute(
      `INSERT INTO todos (id, title, done, created_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         done = excluded.done`,
      [todo.id, todo.title, todo.done, todo.created_at],
    )
  },
  async deleteTodo(id) {
    const db = await getDb()
    await db.execute('DELETE FROM todos WHERE id = $1', [id])
  },
}

const NOTES_KEY = 'elevenapp.notes'
const TODOS_KEY = 'elevenapp.todos'

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  localStorage.setItem(key, JSON.stringify(value))
}

const localStore: Store = {
  async init() {},
  async listNotes() {
    return readJson<Note[]>(NOTES_KEY, []).sort((a, b) => b.updated_at - a.updated_at)
  },
  async upsertNote(note) {
    const notes = readJson<Note[]>(NOTES_KEY, [])
    const index = notes.findIndex((item) => item.id === note.id)
    if (index >= 0) notes[index] = note
    else notes.push(note)
    writeJson(NOTES_KEY, notes)
  },
  async deleteNote(id) {
    writeJson(
      NOTES_KEY,
      readJson<Note[]>(NOTES_KEY, []).filter((item) => item.id !== id),
    )
  },
  async listTodos() {
    return readJson<Todo[]>(TODOS_KEY, []).sort((a, b) => b.created_at - a.created_at)
  },
  async upsertTodo(todo) {
    const todos = readJson<Todo[]>(TODOS_KEY, [])
    const index = todos.findIndex((item) => item.id === todo.id)
    if (index >= 0) todos[index] = todo
    else todos.push(todo)
    writeJson(TODOS_KEY, todos)
  },
  async deleteTodo(id) {
    writeJson(
      TODOS_KEY,
      readJson<Todo[]>(TODOS_KEY, []).filter((item) => item.id !== id),
    )
  },
}

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export const store: Store = isTauri ? tauriStore : localStore

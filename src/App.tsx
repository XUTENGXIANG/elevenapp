import { useEffect, useState } from 'react'
import { AppShell, type Route } from './components/AppShell'
import { UpdatePrompt } from './components/UpdatePrompt'
import { NotesPage } from './features/notes/NotesPage'
import { ScanPage } from './features/scan/ScanPage'
import { TodosPage } from './features/todos/TodosPage'
import { store } from './lib/db'
import type { OsCapabilities } from './lib/os-capabilities'

export default function App({ osCapabilities }: { osCapabilities: OsCapabilities }) {
  const [route, setRoute] = useState<Route>('notes')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    void store.init().then(() => setReady(true))
  }, [])

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center bg-zinc-950">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500 border-t-transparent" />
          <p className="text-sm text-zinc-500">正在打开本地数据…</p>
        </div>
      </div>
    )
  }

  return (
    <AppShell route={route} onRouteChange={setRoute} osCapabilities={osCapabilities}>
      {route === 'notes' ? <NotesPage /> : route === 'todos' ? <TodosPage /> : <ScanPage />}
      <UpdatePrompt />
    </AppShell>
  )
}

export interface PlatformService {
  readonly name: 'tauri' | 'web'
  notify(title: string, body: string): Promise<void>
}

async function browserNotify(title: string, body: string): Promise<void> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  new Notification(title, { body })
}

const webPlatform: PlatformService = {
  name: 'web',
  notify: browserNotify,
}

const tauriPlatform: PlatformService = {
  name: 'tauri',
  notify: browserNotify,
}

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export const platform: PlatformService = isTauri ? tauriPlatform : webPlatform

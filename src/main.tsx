import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { loadOsCapabilities } from './lib/os-capabilities'
import './index.css'

// 先探测系统能力再渲染：否则会先画一帧“玻璃开着/没开”，再异步纠正。
// 探测有 500ms 超时兜底，失败只会退回 unknown（不误关玻璃、不置灰开关）。
void (async () => {
  const osCapabilities = await loadOsCapabilities()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App osCapabilities={osCapabilities} />
    </StrictMode>,
  )
})()

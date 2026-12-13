import { reactive } from 'vue'
import { callOperation, receiptFor } from './invoke'

declare global {
  interface Window {
    SthMobile?: {
      postMessage(data: string): void
      onmessage: ((event: MessageEvent<string>) => void) | null
    }
  }
}

export const mobileSync = reactive({ enabled: false, notifications: false, pending: false })

export function toggleNotifications() {
  window.SthMobile?.postMessage(JSON.stringify({ type: 'toggle' }))
}

// The native host stores new records and their step IDs. The authenticated page owns all HTTP requests.
export function startMobileSync() {
  const port = window.SthMobile
  if (!port) return
  mobileSync.enabled = true
  let stopped = false
  let writing = false
  let checking = false
  let previous: Map<string, string> | undefined
  const active = () => !stopped && document.visibilityState === 'visible' && navigator.onLine

  async function checkTasks() {
    if (!mobileSync.notifications) { previous = undefined; return }
    if (checking || !active()) return
    checking = true
    try {
      const { items } = await callOperation('tasks.list', { limit: 50 })
      if (!active() || !mobileSync.notifications) return
      const current = new Map(items.map(item => [item.kind + ':' + item.id, item.status]))
      if (previous && [...current].some(([key, status]) => previous!.has(key) && previous!.get(key) !== status)) {
        port!.postMessage(JSON.stringify({ type: 'notify' }))
      }
      previous = current
    } catch { /* resume after reconnect */ }
    finally { checking = false }
  }

  async function sync(raw: string) {
    if (!active() || writing) return
    const { stepId, body, notifications } = JSON.parse(raw)
    mobileSync.notifications = notifications === true
    if (!stepId) {
      mobileSync.pending = false
      void checkTasks()
      return
    }
    if (typeof stepId !== 'string' || typeof body !== 'string' || !body.trim() || body.length > 100000) return
    writing = true
    mobileSync.pending = true
    try {
      const existing = await receiptFor('diary.create', stepId)
      if (!active()) return
      const saved = existing ?? await callOperation('diary.create', { body }, { write: true, stepId, canReplay: active })
      if (!stopped && saved.noteId && saved.body === body) {
        port!.postMessage(JSON.stringify({ type: 'ack', stepId }))
      }
    } finally { writing = false }
  }

  port.onmessage = event => { void sync(event.data).catch(() => { /* keep on device until confirmed */ }) }
  function resume() {
    if (active() && !writing) port!.postMessage(JSON.stringify({ type: 'next' }))
  }
  const events = ['online', 'sth:resume', 'visibilitychange']
  for (const name of events) window.addEventListener(name, resume)
  const interval = window.setInterval(resume, 30000)
  resume()
  return () => {
    stopped = true
    window.clearInterval(interval)
    for (const name of events) window.removeEventListener(name, resume)
    port.onmessage = null
    mobileSync.enabled = mobileSync.notifications = mobileSync.pending = false
  }
}

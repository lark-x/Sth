import { hasAnyUnsaved } from '../navigation/guards'

interface NativePort {
  postMessage(data: string): void
  onmessage: ((event: MessageEvent<string>) => void) | null
}

declare global {
  interface Window {
    SthFiles?: NativePort
    SthNative?: NativePort
    sthWorkspace?: {
      open: (url: string) => boolean
      keyboard: (visible: boolean) => void
      back: () => 'handled' | 'dirty' | 'history'
    }
  }
}

// Only the Android host injects the origin-scoped message port. Ordinary browsers keep their own navigation.
export function connectAndroid(navigate: (path: string) => void) {
  if (!window.SthFiles) return
  let settle: number | undefined
  window.sthWorkspace = {
    keyboard(visible) {
      document.documentElement.toggleAttribute('data-android-ime', visible)
      clearTimeout(settle)
      if (!visible) return
      // Wait for the native resize animation before positioning the active control.
      settle = window.setTimeout(() => {
        const active = document.activeElement
        if (!(active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement)) return
        // Upper-half composer stays pinned near the top of the viewport above the soft keyboard.
        if (active.closest('[data-upper-composer]')) return
        const rect = active.getBoundingClientRect()
        if (rect.top > innerHeight * 0.6 || rect.bottom < 0) active.scrollIntoView({ block: 'center' })
      }, 280)
    },
    open(raw) {
      let url: URL
      try { url = new URL(raw) } catch { return false }
      if (url.origin !== location.origin || url.username || url.password ||
          /^\/(?:api(?:\/|$)|\.well-known(?:\/|$)|\/)/i.test(url.pathname)) return false
      navigate(url.pathname + url.search + url.hash)
      return true
    },
    back() {
      const overlay = document.querySelector('[data-action-sheet], [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]')
      if (overlay) {
        const target = document.activeElement ?? overlay
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
        return 'handled'
      }
      return hasAnyUnsaved() ? 'dirty' : 'history'
    },
  }
  return () => {
    clearTimeout(settle)
    document.documentElement.removeAttribute('data-android-ime')
    delete window.sthWorkspace
  }
}

export class SaveCancelled extends Error {}

let active = false

/** Hand off verified bytes in bounded, acknowledged chunks. Never expose a URL fetch or filesystem API. */
export async function saveAndroidFile(filename: string, blob: Blob, digest: string) {
  const port = window.SthFiles
  if (!port || active) throw new Error('Android 文件保存不可用')
  active = true
  const id = crypto.randomUUID()
  let sequence = 0
  function send(type: string, fields: object = {}) {
    const seq = sequence++
    return new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('保存超时')), type === 'save' ? 300_000 : 30_000)
      port!.onmessage = event => {
        const reply = JSON.parse(event.data)
        if (reply.id !== id || reply.seq !== seq) return
        clearTimeout(timeout)
        if (reply.status === 'ok') resolve()
        else reject(reply.status === 'cancel' ? new SaveCancelled() : new Error('保存失败'))
      }
      try { port!.postMessage(JSON.stringify({ type, id, seq, ...fields })) }
      catch (error) { clearTimeout(timeout); reject(error) }
    })
  }
  try {
    await send('start', { filename, size: blob.size, digest })
    const size = 24 * 1024
    for (let pos = 0; pos < blob.size; pos += size) {
      const bytes = new Uint8Array(await blob.slice(pos, pos + size).arrayBuffer())
      await send('chunk', { data: btoa(String.fromCharCode(...bytes)) })
    }
    await send('save')
  } finally {
    port.onmessage = null
    active = false
  }
}

import { APP_VERSION } from './version'

// 在安全源（HTTPS 或本机回环地址）注册 App Shell Service Worker。
export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
  const { protocol, hostname } = window.location
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
  if (protocol !== 'https:' && !isLocal) return

  const register = () => {
    void navigator.serviceWorker.register('/sw.js?v=' + encodeURIComponent(APP_VERSION), { scope: '/' }).catch(() => {
      /* Restricted WebView or disabled SW falls back gracefully to normal network loading. */
    })
  }
  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

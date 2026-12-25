// 轻量触感反馈封装：Android 走宿主 SthNative 桥接，支持震动的浏览器走 vibrate，iOS PWA / 桌面安全静默。
export type HapticStyle = 'light' | 'medium' | 'success'

function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  return /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function haptic(style: HapticStyle = 'light'): void {
  if (typeof window === 'undefined') return
  const native = (window as { SthNative?: { postMessage: (data: string) => void } }).SthNative
  if (native?.postMessage) {
    try {
      native.postMessage(JSON.stringify({ type: 'haptic', style }))
    } catch { /* Ignore native bridge errors */ }
    return
  }
  if (isIOSDevice() || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  if (typeof matchMedia === 'function' && !matchMedia('(pointer: coarse)').matches) return
  try {
    const pattern = style === 'success' ? [10, 30, 12] : style === 'medium' ? 14 : 8
    navigator.vibrate(pattern)
  } catch { /* Ignore browser vibration restrictions */ }
}

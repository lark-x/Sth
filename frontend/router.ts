// P2 路由与契约修复（2026-12 批次 2）。App.vue 的路由 computed 由这里给出，便于整体替换。
// 段数/形状/解码非法一律回 not-found；解码失败不得抛出 URIError 白屏。
/** 解码一段地址；非法编码返回 undefined（由调用方判 404），不抛出 */
export function safeDecode(segment: string): string | undefined {
  try { return decodeURIComponent(segment) } catch { return undefined }
}

/** 解码查询参数值；非法编码视为没有提供这个参数 */
export function safeParam(params: URLSearchParams, name: string): string | undefined {
  const raw = params.get(name)
  if (raw === null) return undefined
  try { return decodeURIComponent(raw) } catch { return undefined }
}

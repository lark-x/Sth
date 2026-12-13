import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { SaveCancelled, saveAndroidFile } from '../api/android'
import { ApiError, invoke } from '../api/invoke'
import type { PreparedReadable, ReadableInput } from './types'

export type DocumentTarget = Extract<ReadableInput, { target: 'document' }>
export type Preset = 'book-text' | 'manuscript'
const preferenceKey = 'sth.readableExport.preset'
function storedPreset(): Preset { try { return localStorage.getItem(preferenceKey) === 'manuscript' ? 'manuscript' : 'book-text' } catch { return 'book-text' } }
export const preferences = reactive({ preset: storedPreset(), format: 'md' as 'md' | 'html', includeMissingList: false })
watch(() => preferences.preset, value => { try { localStorage.setItem(preferenceKey, value) } catch { /* private browsing */ } })

function message(error: unknown): string {
  if (error instanceof SaveCancelled) return '已取消保存。'
  if (error instanceof ApiError) {
    if (error.status === 409) return '内容已更新，请刷新导出预览后重新下载。'
    if (error.status === 401) return '登录已失效，请重新登录工作区后刷新。'
    if (error.status === 404) return '这份内容或修订已无法读取，请刷新后重试。'
    if (error.status === 413) return '导出超过 32 MiB，请按单篇导出。'
  }
  return '下载未完成，请检查工作区连接后刷新重试。'
}
export function downloadUrl(prepared: PreparedReadable, disposition: 'attachment' | 'inline' = 'attachment'): string {
  const options = prepared.options
  const params = new URLSearchParams({ format: options.format ?? 'md', expected: prepared.fingerprint })
  if (disposition !== 'attachment') params.set('disposition', disposition)
  if (options.target === 'project') {
    params.set('preset', options.preset ?? 'book-text'); params.set('includeMissingList', options.includeMissingList ? '1' : '0')
    return `/api/web/exports/project/${encodeURIComponent(options.projectId)}?${params}`
  }
  if (options.revision !== undefined) params.set('revision', String(options.revision))
  return `/api/web/exports/document/${options.kind}/${encodeURIComponent(options.id)}?${params}`
}
export async function downloadPrepared(prepared: PreparedReadable, signal?: AbortSignal) {
  const response = await fetch(downloadUrl(prepared), { credentials: 'same-origin', cache: 'no-store', headers: { 'X-Sth-Web-Client': 'browser' }, signal: signal ?? AbortSignal.timeout(30_000) })
  if (response.status !== 200) {
    // Consume the small JSON error response so the connection is released immediately.
    const failure = await response.json().catch(() => undefined) as { code?: string } | undefined
    throw new ApiError('server', response.status, failure?.code ?? 'download_failed', '下载失败')
  }
  const disposition = response.headers.get('content-disposition') ?? ''
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1]
  const expectedType = prepared.options.format === 'html' ? 'text/html' : 'text/markdown'
  if (!/^attachment\s*;/i.test(disposition) || !encoded || response.headers.get('content-type')?.split(';')[0] !== expectedType) {
    await response.body?.cancel()
    throw new Error('Invalid download response')
  }
  let filename: string
  try { filename = decodeURIComponent(encoded) } catch { throw new Error('Invalid download filename') }
  if (filename !== prepared.filename) throw new Error('Unexpected download filename')
  // Validate status, disposition and the COMPLETE response before asking the browser to save it.
  // This prevents an error JSON or truncated response from being saved as a manuscript.
  const blob = await response.blob()
  if (signal?.aborted) return
  if (blob.size === 0 || blob.size > 32 * 1024 * 1024) throw new Error('Invalid download size')
  const expectedHash = response.headers.get('x-sth-export-sha256')
  if (expectedHash && globalThis.crypto?.subtle) {
    if (!/^[a-f0-9]{64}$/i.test(expectedHash)) throw new Error('Invalid download digest')
    const bytes = await blob.arrayBuffer()
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
    const actualHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    if (actualHash !== expectedHash.toLowerCase()) throw new Error('Download digest mismatch')
  }
  if (window.SthFiles) {
    if (!expectedHash || !crypto.subtle) throw new Error('Missing export digest')
    await saveAndroidFile(filename, blob, expectedHash)
    return
  }
  const url = URL.createObjectURL(blob), link = document.createElement('a')
  link.href = url; link.download = filename; link.hidden = true
  document.body.append(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
export function useProjectExport(projectId: () => string) {
  const prepared = ref<PreparedReadable>(), busy = ref(false), downloading = ref(false), error = ref(''), status = ref('')
  let sequence = 0, controller: AbortController | undefined
  const input = computed<ReadableInput>(() => ({ target: 'project', projectId: projectId(), ...preferences }))
  async function refresh() {
    const current = ++sequence
    controller?.abort(); downloading.value = false; prepared.value = undefined; error.value = ''; status.value = ''
    if (!projectId()) { busy.value = false; return }
    busy.value = true
    try {
      const result = await invoke<PreparedReadable>('export.readable.prepare', input.value)
      if (current === sequence) prepared.value = result
    } catch (failure) { if (current === sequence) error.value = message(failure) }
    finally { if (current === sequence) busy.value = false }
  }
  async function download() {
    if (!prepared.value || downloading.value) return
    const current = sequence
    controller = new AbortController(); downloading.value = true; error.value = ''; status.value = ''
    try { await downloadPrepared(prepared.value, AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)])); if (current === sequence) status.value = window.SthFiles ? '文件已保存。' : '文件已交给浏览器下载。' }
    catch (failure) { if (current === sequence) { if (failure instanceof SaveCancelled) status.value = message(failure); else { error.value = message(failure); prepared.value = undefined } } }
    finally { if (current === sequence) downloading.value = false }
  }
  watch(input, refresh, { immediate: true, flush: 'sync' })
  onBeforeUnmount(() => { sequence++; controller?.abort() })
  return { prepared, busy, downloading, error, status, refresh, download }
}
export function useDocumentExport(target: () => DocumentTarget | undefined, dirty: () => boolean) {
  const busy = ref(false)
  let disposed = false
  const controller = new AbortController()
  onBeforeUnmount(() => { disposed = true; controller.abort() })
  async function download() {
    const selected = target()
    if (!selected || busy.value) return
    busy.value = true
    if (dirty()) toast('仅导出已保存的内容', { description: '当前未保存的修改不会包含在本次 Markdown 中。' })
    try {
      const prepared = await invoke<PreparedReadable>('export.readable.prepare', { ...selected, format: 'md' })
      const current = target()
      if (disposed || selected.id !== current?.id || selected.kind !== current.kind) return
      await downloadPrepared(prepared, AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]))
    } catch (failure) {
      if (!disposed && !(failure instanceof SaveCancelled)) toast.error(message(failure), { action: { label: '刷新重试', onClick: download } })
    } finally { busy.value = false }
  }
  return { busy, download }
}

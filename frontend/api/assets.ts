import { ApiError, invoke } from './invoke'
import type { List } from './types'

export type AssetKind = 'image' | 'audio'
export interface AssetMetadata {
  assetId: string
  kind: AssetKind
  name?: string
  contentType: string
  byteLength: number
  sha256: string
  href: string
}

export const MAX_ASSET_BYTES = 8 * 1024 * 1024
export const ASSET_ACCEPT: Record<AssetKind, string> = {
  image: '.png,.jpg,.jpeg,.gif,.webp,image/png,image/jpeg,image/gif,image/webp',
  audio: '.wav,.mp3,.ogg,.flac,audio/wav,audio/mpeg,audio/ogg,audio/flac',
}
const EXTENSIONS: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', flac: 'audio/flac',
}
// Keep aliases aligned with src/assets/index.ts; the server checks the file signature too.
const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg', 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav', 'audio/mp3': 'audio/mpeg', 'audio/x-flac': 'audio/flac',
}
const MIME_TYPES = new Set(Object.values(EXTENSIONS))

export function assetContentHref(assetId: string): string {
  return `/api/web/assets/${encodeURIComponent(assetId)}/content`
}

/** Fetch every page, including assets beyond the service's 50-item page limit. */
export async function listAssets(kind?: AssetKind): Promise<AssetMetadata[]> {
  const items: AssetMetadata[] = []
  for (let offset = 0; ; offset += 50) {
    const page = await invoke<List<AssetMetadata>>('asset.list', { ...(kind ? { kind } : {}), limit: 50, offset })
    items.push(...page.items)
    if (page.items.length < 50) return items
  }
}

export function readAsset(assetId: string): Promise<AssetMetadata> {
  return invoke<AssetMetadata>('asset.read', { assetId })
}

function fileContentType(file: File, expectedKind: AssetKind): string {
  const formats = expectedKind === 'image' ? 'PNG、JPEG、GIF 或 WebP 图片' : 'WAV、MP3、OGG 或 FLAC 音频'
  const unsupported = () => new Error(`不支持这个文件格式，请选择 ${formats}。`)
  const extension = file.name.match(/\.([^.]+)$/)?.[1]?.toLowerCase()
  const fromExtension = extension ? EXTENSIONS[extension] : undefined
  const rawMime = file.type.trim().toLowerCase()
  const mime = MIME_ALIASES[rawMime] ?? rawMime
  // Some browsers supply no type, or a generic binary type. Only then infer it from the suffix.
  const contentType = !mime || mime === 'application/octet-stream' ? fromExtension : mime
  if (!contentType || !MIME_TYPES.has(contentType) || !contentType.startsWith(`${expectedKind}/`)) throw unsupported()
  if (extension && (!fromExtension || fromExtension !== contentType)) {
    throw new Error(`文件扩展名与格式不一致，请重新导出为 ${formats} 后上传。`)
  }
  return contentType
}

export async function uploadAssetFile(file: File, expectedKind: AssetKind): Promise<AssetMetadata> {
  if (file.size < 1) throw new Error('这个文件是空的，请选择有内容的文件。')
  if (file.size > MAX_ASSET_BYTES) throw new Error('文件超过 8 MiB，请压缩或裁剪后再上传。')
  if (!file.name.trim() || file.name.length > 240 || /[\p{Cc}\p{Surrogate}]/u.test(file.name)) {
    throw new Error('文件名不可为空、含控制字符或超过 240 个字符，请重命名后再上传。')
  }
  const contentType = fileContentType(file, expectedKind)
  let bytes: Uint8Array
  try { bytes = new Uint8Array(await file.arrayBuffer()) }
  catch { throw new Error('无法读取这个文件，请重新选择后上传。') }
  if (!bytes.length || bytes.length > MAX_ASSET_BYTES) throw new Error('文件大小须在 1 字节到 8 MiB 之间。')
  // Chunk the conversion to avoid argument-stack overflow; encode once so padding is canonical.
  const chunks: string[] = []
  for (let start = 0; start < bytes.length; start += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(start, start + 0x8000)))
  }
  const data = btoa(chunks.join(''))
  try {
    return await invoke<AssetMetadata>('asset.import', { contentType, data, name: file.name }, { write: true })
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === 'asset_unsupported_type') throw new Error('文件内容与格式不符，或文件已损坏。请重新导出后上传；OGG 需使用 Opus 或 Vorbis 编码。')
      if (error.code === 'asset_invalid_data' || error.kind === 'too_large') throw new Error('上传失败：文件须有内容且不超过 8 MiB。')
      if (error.code === 'asset_invalid_name') throw new Error('文件名无法使用，请重命名后再上传。')
      if (error.kind === 'network') throw new Error('上传结果暂未确认，请恢复网络后打开素材库检查文件是否已上传。')
      if (error.kind === 'auth' || error.kind === 'forbidden') throw new Error('上传失败：连接已失效，请重新连接工作区后再试。')
    }
    throw new Error('上传失败，服务暂时无法处理这个文件，请稍后重试。')
  }
}

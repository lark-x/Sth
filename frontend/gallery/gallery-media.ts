import type { GalleryItem } from './gallery-api'

function extensionFor(contentType: string) {
  if (contentType === 'image/jpeg') return 'jpg'
  if (contentType === 'image/webp') return 'webp'
  if (contentType === 'image/gif') return 'gif'
  return 'png'
}

function originalName(item: GalleryItem) {
  const fallback = `${item.kind}-${(item.assetId ?? item.mediaId ?? 'image').slice(0, 8)}.${extensionFor(item.contentType)}`
  return (item.name?.trim() || fallback).replace(/[\\/:*?"<>|]+/g, '-')
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function downloadOriginal(item: GalleryItem) {
  const response = await fetch(item.contentHref, { credentials: 'same-origin' })
  if (!response.ok) throw new Error('原图下载失败，请稍后重试。')
  saveBlob(await response.blob(), originalName(item))
}

async function decodeImage(blob: Blob) {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob)
    return {
      source: bitmap as CanvasImageSource,
      width: bitmap.width,
      height: bitmap.height,
      release: () => bitmap.close(),
    }
  }
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = url
    await image.decode()
    return {
      source: image as CanvasImageSource,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
}

async function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))
}

/**
 * Re-encode the visible pixels onto a fresh canvas so EXIF, PNG text chunks,
 * WebP metadata and generator workflow payloads never leave the device.
 */
export async function sanitizedImageFile(item: GalleryItem) {
  const response = await fetch(item.contentHref, { credentials: 'same-origin' })
  if (!response.ok) throw new Error('无法读取这张图片。')
  const decoded = await decodeImage(await response.blob())
  try {
    const canvas = document.createElement('canvas')
    canvas.width = decoded.width
    canvas.height = decoded.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('当前浏览器无法处理这张图片。')
    context.drawImage(decoded.source, 0, 0)
    const clean = await canvasBlob(canvas, 'image/png')
    if (!clean) throw new Error('无法生成可分享的图片文件。')
    const stem = originalName(item).replace(/\.[^.]+$/, '')
    return new File([clean], `${stem}-share.png`, { type: 'image/png' })
  } finally {
    decoded.release()
  }
}

export async function shareSanitized(item: GalleryItem): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = await sanitizedImageFile(item)
  if (typeof navigator.share === 'function') {
    const canShare = typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })
    if (canShare) {
      try {
        await navigator.share({ files: [file], title: item.name?.trim() || 'Sth 图片' })
        return 'shared'
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
      }
    }
  }
  saveBlob(file, file.name)
  return 'downloaded'
}

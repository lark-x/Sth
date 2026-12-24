import { invoke } from '../api/invoke'

export type GalleryScope = 'all' | 'favorites' | 'album' | 'trash'
export type GalleryKind = 'asset' | 'media'

export interface GalleryUsage {
  projectId: string
  title: string
  kind: 'illustration' | 'reference'
  href?: string
}

export interface GalleryItem {
  key: string
  kind: GalleryKind
  origin: 'imported' | 'generated'
  assetId?: string
  mediaId?: string
  name?: string
  contentType: string
  byteLength: number
  sha256: string
  contentHref: string
  href: string
  createdAt: string | null
  width?: number
  height?: number
  favorite: boolean
  deletedAt: string | null
  revision: number
  albumIds: string[]
  usages: GalleryUsage[]
  parentKey?: string
  prompt?: string
  service?: string
  method?: string
  groupId?: string
  parameters?: Record<string, string | number | boolean>
  sourceText?: string
}

export interface GalleryAlbum {
  albumId: string
  name: string
  itemCount: number
  coverHref?: string
  createdAt: string
  updatedAt: string
  revision: number
}

export interface GalleryListResult {
  items: GalleryItem[]
  total: number
}

export interface GalleryDetail {
  item: GalleryItem
  source?: GalleryItem
  derived: GalleryItem[]
  versions: GalleryItem[]
  albums: GalleryAlbum[]
  usages: GalleryUsage[]
}

export interface GalleryListInput {
  scope?: GalleryScope
  albumId?: string
  kind?: GalleryKind
  query?: string
  limit?: number
  offset?: number
}

export interface GalleryMetadataInput {
  key: string
  parentKey?: string | null
  prompt?: string | null
  service?: string | null
  method?: string | null
  groupId?: string | null
  parameters?: Record<string, string | number | boolean> | null
  sourceText?: string | null
  createdAt?: string | null
  expectedRevision?: number
}

export function revisionsFor(items: readonly GalleryItem[]) {
  return Object.fromEntries(items.map(item => [item.key, item.revision]))
}

export async function loadGallery(input: GalleryListInput = {}): Promise<GalleryListResult> {
  const items: GalleryItem[] = []
  const limit = 100
  let offset = 0
  let total = 0
  for (;;) {
    const page = await invoke<GalleryListResult>('gallery.list', { ...input, limit, offset })
    items.push(...page.items)
    total = page.total
    offset += page.items.length
    if (!page.items.length || offset >= total) return { items, total }
  }
}

export function readGallery(key: string) {
  return invoke<GalleryDetail>('gallery.read', { key })
}

export function favoriteGallery(keys: readonly string[], favorite: boolean, expectedRevisions?: Record<string, number>) {
  return invoke<{ items: GalleryItem[] }>('gallery.favorite', {
    keys: [...keys], favorite, ...(expectedRevisions ? { expectedRevisions } : {}),
  }, { write: true })
}

export function trashGallery(keys: readonly string[], expectedRevisions?: Record<string, number>) {
  return invoke<{ items: GalleryItem[]; usages: GalleryUsage[] }>('gallery.trash', {
    keys: [...keys], ...(expectedRevisions ? { expectedRevisions } : {}),
  }, { write: true })
}

export function restoreGallery(keys: readonly string[], expectedRevisions?: Record<string, number>) {
  return invoke<{ items: GalleryItem[] }>('gallery.restore', {
    keys: [...keys], ...(expectedRevisions ? { expectedRevisions } : {}),
  }, { write: true })
}

export function setGalleryMetadata(input: GalleryMetadataInput) {
  return invoke<{ item: GalleryItem }>('gallery.metadata.set', input, { write: true })
}

export function listAlbums() {
  return invoke<{ items: GalleryAlbum[] }>('gallery.album.list', {})
}

export function createAlbum(name: string) {
  return invoke<{ album: GalleryAlbum }>('gallery.album.create', { name }, { write: true })
}

export function renameAlbum(albumId: string, name: string, expectedRevision?: number) {
  return invoke<{ album: GalleryAlbum }>('gallery.album.rename', {
    albumId, name, ...(expectedRevision === undefined ? {} : { expectedRevision }),
  }, { write: true })
}

export function deleteAlbum(albumId: string, expectedRevision?: number) {
  return invoke<{ albumId: string }>('gallery.album.delete', {
    albumId, ...(expectedRevision === undefined ? {} : { expectedRevision }),
  }, { write: true })
}

export function addToAlbum(albumId: string, keys: readonly string[]) {
  return invoke<{ album: GalleryAlbum }>('gallery.album.add', { albumId, keys: [...keys] }, { write: true })
}

export function removeFromAlbum(albumId: string, keys: readonly string[]) {
  return invoke<{ album: GalleryAlbum }>('gallery.album.remove', { albumId, keys: [...keys] }, { write: true })
}

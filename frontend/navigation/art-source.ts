import { newUuid } from '../lib/uuid'

export interface ArtSource {
  kind: 'diary' | 'draft'
  id: string
  revision: number
  text: string
}

// Only a short-lived identifier travels through browser history.
let pending: (ArtSource & { token: string }) | undefined

export function composeFromText(source: ArtSource) {
  pending = { ...source, token: newUuid() }
  return '/gallery?compose=&source=' + pending.token
}

export function artSourceFor(token: string | null) {
  if (!pending || pending.token !== token) return
  const { kind, id, revision, text } = pending
  return { kind, id, revision, text }
}

export function clearArtSource() {
  pending = undefined
}

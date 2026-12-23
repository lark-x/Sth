import { afterEach, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { annotationSource, displayAnnotations, useRecordAnnotations, type Annotation } from '../../frontend/records/annotation-store'
import { useTextModels } from '../../frontend/settings/text-models'
import { RECORDS } from '../../frontend/records/store'
import { matchRoute } from '../../frontend/router'

const original = { title: '标题', quote: null, note: '说明', source: '来源', url: '' }
const item = (id: string, start: number | null): Annotation => ({
  annotationId: id, ...original, original, deleted: false, capturedAt: '',
  range: start == null ? null : { start, end: start + 2 },
})

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.unstubAllGlobals()
  RECORDS.body = ''
})

it('shows the source domain when an annotation has a placeholder for its title', () => {
  expect(annotationSource({ ...original, source: 'N/A', url: 'https://www.example.org/story' })).toBe('example.org')
  expect(annotationSource({ ...original, source: 'N/A' })).toBe('')
  expect(annotationSource(original)).toBe('来源')
})

it('numbers follow reading order, ties preserve insertion order, deleted items stay out of the display', () => {
  const items = [item('a', 2), item('b', 0), item('c', 0), item('d', null), { ...item('e', 2), deleted: true }]
  const visible = displayAnnotations(items, '梨花落雪', '夜里梨花落雪')
  expect(visible.map(v => [v.annotationId, v.number, v.range?.start])).toEqual([
    ['b', '①', 2], ['c', '②', 2], ['a', '③', 4], ['d', '④', undefined],
  ])
  expect(displayAnnotations(items, '梨花落雪', '落雪')[1].range).toBeNull()
  expect(items[1].range).toEqual({ start: 0, end: 2 })
  expect(matchRoute('/diaries/example?annotation=b&revision=2')).toMatchObject({
    name: 'records', id: 'example', revision: 2, annotation: 'b',
  })
})

it('an invalid, whitespace-only or stale selection cannot become a full-document query', async () => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  const scope = effectScope()
  try {
    const store = scope.run(() => useRecordAnnotations(() => undefined, () => {}))!
    RECORDS.body = '雪 夜'
    for (const range of [{ start: 1, end: 2 }, { start: -1, end: 2 }, { start: 0, end: 4 }]) {
      store.select(range)
      await store.find()
      expect(store.s.queryError).toMatch(/重新选择/)
    }
    store.select({ start: 0, end: 1 })
    RECORDS.body = '秋天'
    await store.find()
    expect(store.s.queryError).toMatch(/重新选择/)
    store.select(null)
    expect(store.s.count).toBe(2)
    store.setCount('3')
    store.setCount('1.5')
    await store.find()
    expect(store.s.queryError).toMatch(/整数/)
    expect(localStorage.getItem('sth.annotation-count')).toBe('3')
    expect(request).not.toHaveBeenCalled()
  } finally { scope.stop() }
})

it('an interrupted model save verifies its original receipt and keeps credentials out of session storage', async () => {
  const connection = { modelId: 'm1', model: 'local', baseUrl: 'http://localhost:11434/v1', hasKey: true }
  const settings = { revision: 1, items: [connection], defaultId: connection.modelId }
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ result: { revision: 0, items: [], defaultId: null } }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ result: settings }))
  vi.stubGlobal('fetch', request)
  const models = useTextModels()
  await models.load()
  models.edit()
  const credential = 'local-only-test-credential'
  Object.assign(models.state, { baseUrl: connection.baseUrl, model: connection.model, confirmedLocal: true, key: credential })
  await models.save()
  expect(models.state.pending).toBe(true)
  expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(credential)
  await models.change()
  expect(models.state.key).toBe('')
  expect(models.current.value?.modelId).toBe('m1')
  const [,, firstCheck, secondCheck] = request.mock.calls
  expect(firstCheck[0]).toBe('/api/web/receipt')
  expect(secondCheck[0]).toBe('/api/web/receipt')
  expect(firstCheck[1]?.body).toEqual(secondCheck[1]?.body)
  expect(String(firstCheck[1]?.body)).not.toContain(credential)
})

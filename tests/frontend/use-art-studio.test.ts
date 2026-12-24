import { describe, expect, it } from 'vitest'
import {
  deriveArtMethod,
  formatArtCompactOptionsLabel,
  isArtServiceSupported,
} from '../../frontend/art/use-art-studio'
import type { ArtSettings } from '../../frontend/art/api'

const makeSettings = (overrides?: Partial<ArtSettings>): ArtSettings => ({
  revision: 1,
  promptPreview: false,
  textModelReady: true,
  defaultService: 'auto',
  services: [
    {
      id: 'comfyui',
      label: 'ComfyUI',
      available: true,
      capabilities: { generate: true, edit: false, redraw: true, multi: true },
      message: 'ComfyUI ready',
    },
    {
      id: 'gpt-image',
      label: '模型路由',
      available: true,
      capabilities: { generate: true, edit: true, redraw: true, multi: true },
      message: 'Router ready',
    },
  ],
  router: {
    baseUrl: 'http://127.0.0.1:61621/v1',
    model: 'flux-1-dev',
    protocol: 'auto',
    size: '1024x1024',
    quality: 'auto',
    hasKey: false,
    activeSource: 'router',
  },
  ...overrides,
})

describe('use-art-studio pure helpers', () => {
  it('derives generation method from reference presence and mode', () => {
    expect(deriveArtMethod(undefined, 'edit')).toBe('generate')
    expect(deriveArtMethod(undefined, 'redraw')).toBe('generate')
    expect(deriveArtMethod('asset:1', 'edit')).toBe('edit')
    expect(deriveArtMethod('asset:1', 'redraw')).toBe('redraw')
  })

  it('checks service availability and method capability', () => {
    const settings = makeSettings()
    expect(isArtServiceSupported(null, 'auto', 'generate')).toBe(false)
    expect(isArtServiceSupported(settings, 'auto', 'edit')).toBe(true)
    expect(isArtServiceSupported(settings, 'comfyui', 'edit')).toBe(false)
    expect(isArtServiceSupported(settings, 'comfyui', 'redraw')).toBe(true)
    expect(isArtServiceSupported(settings, 'gpt-image', 'edit')).toBe(true)

    const unavailable = makeSettings({
      services: settings.services.map(item => ({ ...item, available: false })),
    })
    expect(isArtServiceSupported(unavailable, 'auto', 'generate')).toBe(false)
  })

  it('formats compact options label for mobile and desktop pills', () => {
    expect(formatArtCompactOptionsLabel(true, false, false, 'auto', undefined, 1)).toBe('AI 整理 · 1 张')
    expect(formatArtCompactOptionsLabel(true, true, false, 'auto', undefined, 2)).toBe('原文 · 2 张')
    expect(formatArtCompactOptionsLabel(false, false, true, 'comfyui', 'ComfyUI', 4)).toBe('原文 · ComfyUI · 4 张')
    expect(formatArtCompactOptionsLabel(true, false, false, 'gpt-image', '模型路由', 1)).toBe('AI 整理 · 1 张')
  })
})

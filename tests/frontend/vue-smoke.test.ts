import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { mount } from '@vue/test-utils'
import StudioShell from '../../frontend/layouts/StudioShell.vue'
import BookCover from '../../frontend/workbench/BookCover.vue'
import NotFoundPage from '../../frontend/components/NotFoundPage.vue'
import StoryProse from '../../frontend/workbench/StoryProse.vue'
import { LIBRARY } from '../../frontend/library/library'
import { ROUTER_KEY } from '../../frontend/navigation/context'
import { matchRoute } from '../../frontend/router'
import { PROJECTS } from '../../frontend/settings/projects'
import { chooseCover } from '../../frontend/workbench/reading'

describe('Vue SFC smoke mounts', () => {
  afterEach(() => {
    localStorage.clear()
    LIBRARY.projects = []
    LIBRARY.state = 'loading'
    delete PROJECTS.profiles['p-1']
    delete PROJECTS.state['p-1']
  })

  it('renders fallback SVG title in BookCover and switches to image when cover is chosen', () => {
    const fallbackWrapper = mount(BookCover, {
      props: { id: 'proj-cover-1', title: '杉渡长夜故事' },
    })
    expect(fallbackWrapper.find('svg text').text()).toBe('杉渡长夜')
    expect(fallbackWrapper.find('img').exists()).toBe(false)

    chooseCover('proj-cover-2', 'asset-cover-88')
    const imageWrapper = mount(BookCover, {
      props: { id: 'proj-cover-2', title: '杉渡长夜' },
    })
    const img = imageWrapper.find('img')
    expect(img.exists()).toBe(true)
    expect(img.attributes('src')).toBe('/api/web/assets/asset-cover-88/content')
  })

  it('mounts StudioShell and hides sidebar and top bar cleanly when immersive=true', async () => {
    LIBRARY.projects = [{ projectId: 'p-1', title: '雾港来信' }]
    LIBRARY.state = 'ready'
    PROJECTS.profiles['p-1'] = { projectId: 'p-1', title: '雾港来信', revision: 1, kind: 'standalone', summary: '海上雾港故事' }
    PROJECTS.state['p-1'] = 'ready'
    const navigate = vi.fn()
    const routePath = ref('/projects/p-1?step=story')
    const wrapper = mount(StudioShell, {
      props: {
        route: matchRoute(routePath.value),
        activeProjectId: 'p-1',
        activeStep: 'story',
        immersive: false,
      },
      global: {
        provide: {
          [ROUTER_KEY as symbol]: {
            routePath,
            route: computed(() => matchRoute(routePath.value)),
            navigate,
            replace: vi.fn(),
            openSearch: vi.fn(),
          },
        },
        stubs: {
          AiConnectDialog: true,
          ActivityDialog: true,
          AssetPickerUpload: true,
          ReadingOptions: true,
        },
      },
    })

    const header = wrapper.find('header[aria-label="工作台顶栏"]')
    expect(header.exists()).toBe(true)
    expect(header.classes()).not.toContain('hidden')
    expect(wrapper.text()).toContain('雾港来信')

    await wrapper.setProps({ immersive: true })
    expect(wrapper.find('header[aria-label="工作台顶栏"]').classes()).toContain('hidden')
  })

  it('renders NotFoundPage and delegates navigation to provided router', async () => {
    const navigate = vi.fn()
    const routePath = ref('/missing')
    const wrapper = mount(NotFoundPage, {
      props: { displayPath: '/missing/page' },
      global: {
        provide: {
          [ROUTER_KEY as symbol]: {
            routePath,
            route: computed(() => matchRoute(routePath.value)),
            navigate,
            replace: vi.fn(),
            openSearch: vi.fn(),
          },
        },
      },
    })
    expect(wrapper.text()).toContain('/missing/page')
    await wrapper.find('a').trigger('click')
    expect(navigate).toHaveBeenCalledWith('/')
  })

  it('applies immersive classes directly on StoryProse when immersive=true', () => {
    const normal = mount(StoryProse, { props: { modelValue: '第一段' } })
    expect(normal.find('.prose-sth').classes()).toContain('min-h-96')
    expect(normal.find('.prose-sth').classes()).not.toContain('min-h-[75dvh]')

    const immersive = mount(StoryProse, { props: { modelValue: '第一段', immersive: true } })
    expect(immersive.find('.prose-sth').classes()).toContain('min-h-[75dvh]')
    expect(immersive.find('.prose-sth').classes()).not.toContain('min-h-96')
  })
})

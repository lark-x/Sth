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

function seedProject() {
  LIBRARY.projects = [{ projectId: 'p-1', title: '雾港来信' }]
  LIBRARY.state = 'ready'
  PROJECTS.profiles['p-1'] = { projectId: 'p-1', title: '雾港来信', revision: 1, kind: 'standalone', summary: '海上雾港故事' }
  PROJECTS.state['p-1'] = 'ready'
}

describe('Vue SFC smoke mounts', () => {
  afterEach(() => {
    localStorage.clear()
    LIBRARY.projects = []
    LIBRARY.state = 'loading'
    delete PROJECTS.profiles['p-1']
    delete PROJECTS.state['p-1']
  })

  it('shows the title and compact initial, uses the selected book cover, and recovers on image failure', async () => {
    const fallbackWrapper = mount(BookCover, {
      props: { id: 'proj-cover-1', title: '杉渡长夜故事' },
    })
    expect(fallbackWrapper.get('.atelier-book-title').text()).toBe('杉渡长夜故事')
    await fallbackWrapper.setProps({ compact: true })
    expect(fallbackWrapper.get('.atelier-book-initial').text()).toBe('杉')
    expect(fallbackWrapper.find('.atelier-book-title').exists()).toBe(false)
    expect(fallbackWrapper.find('img').exists()).toBe(false)

    chooseCover('proj-cover-2', 'asset-cover-88')
    const imageWrapper = mount(BookCover, {
      props: { id: 'proj-cover-2', title: '杉渡长夜' },
    })
    const img = imageWrapper.find('img')
    expect(img.exists()).toBe(true)
    expect(img.attributes('src')).toBe('/api/web/assets/asset-cover-88/content')
    expect(imageWrapper.find('.atelier-book-cloth').exists()).toBe(false)
    await img.trigger('error')
    expect(imageWrapper.get('.atelier-book-title').text()).toBe('杉渡长夜')
  })

  it('mounts StudioShell and hides sidebar and top bar cleanly when immersive=true', async () => {
    seedProject()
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
    expect(wrapper.find('header[aria-label="工作台顶栏"]').exists()).toBe(false)
    wrapper.unmount()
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

  it('shows MobileTabBar only on depth-0 mobile root routes and hides it on detail/nested routes', async () => {
    seedProject()
    const origMatchMedia = window.matchMedia
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
    try {
      const mountAt = (path: string) => {
        const routePath = ref(path)
        const route = matchRoute(path)
        return mount(StudioShell, {
          props: {
            route,
            activeProjectId: route.name === 'projects' ? route.id : undefined,
            activeStep: route.name === 'projects' ? route.step : undefined,
          },
          global: {
            provide: {
              [ROUTER_KEY as symbol]: {
                routePath,
                route: computed(() => matchRoute(routePath.value)),
                navigate: vi.fn(),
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
      }

      for (const rootPath of ['/', '/diaries', '/books', '/gallery']) {
        const wrapper = mountAt(rootPath)
        expect(wrapper.find('[data-mobile-tabbar]').exists(), rootPath).toBe(true)
        wrapper.unmount()
      }
      for (const nestedPath of ['/diaries/n-1', '/projects/p-1?step=story', '/gallery?album=a-1', '/gallery?image=i-1', '/settings', '/jobs']) {
        const wrapper = mountAt(nestedPath)
        expect(wrapper.find('[data-mobile-tabbar]').exists(), nestedPath).toBe(false)
        wrapper.unmount()
      }
    } finally {
      window.matchMedia = origMatchMedia
    }
  })

  it('applies immersive classes directly on StoryProse when immersive=true', () => {
    const normal = mount(StoryProse, { props: { modelValue: '第一段' } })
    expect(normal.find('.prose-sth').classes()).toContain('ProseMirror')
    expect(normal.find('.prose-sth').classes()).not.toContain('min-h-[75dvh]')

    const immersive = mount(StoryProse, { props: { modelValue: '第一段', immersive: true } })
    expect(immersive.find('.prose-sth').classes()).toContain('min-h-[75dvh]')
  })
})

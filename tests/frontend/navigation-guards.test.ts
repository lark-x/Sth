import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, computed, ref } from 'vue'
import { mount } from '@vue/test-utils'
import {
  _resetLeaveGuardsForTest,
  blockingGuards,
  discardBlockingGuards,
  hasAnyUnsaved,
  registerLeaveGuard,
} from '../../frontend/navigation/guards'
import { provideRouter, useRouter } from '../../frontend/navigation/context'
import { matchRoute } from '../../frontend/router'

describe('navigation leave guards & typed router context', () => {
  afterEach(() => {
    _resetLeaveGuardsForTest()
    history.replaceState(null, '', '/')
  })

  it('tracks dirty guards, respects allowTransition, and discards cleanly', () => {
    const discardProfile = vi.fn()
    const discardRecord = vi.fn()
    let profileDirty = true
    let recordDirty = false

    const unregisterProfile = registerLeaveGuard({
      id: 'project-profile',
      isDirty: () => profileDirty,
      discard: () => {
        profileDirty = false
        discardProfile()
      },
      allowTransition: from => from.name === 'projects',
    })
    registerLeaveGuard({
      id: 'records',
      isDirty: () => recordDirty,
      discard: () => {
        recordDirty = false
        discardRecord()
      },
    })

    const onProjectRoute = matchRoute('/projects/p1?step=world')
    const onRecordsRoute = matchRoute('/diaries/n1')

    expect(hasAnyUnsaved()).toBe(true)
    expect(blockingGuards(onProjectRoute, '/diaries')).toEqual([])

    recordDirty = true
    const blockedOnProject = blockingGuards(onProjectRoute, '/')
    expect(blockedOnProject.map(g => g.id)).toEqual(['records'])

    const blockedFromRecords = blockingGuards(onRecordsRoute, '/')
    expect(blockedFromRecords.map(g => g.id)).toEqual(['project-profile', 'records'])

    discardBlockingGuards(blockedFromRecords)
    expect(discardProfile).toHaveBeenCalledTimes(1)
    expect(discardRecord).toHaveBeenCalledTimes(1)
    expect(hasAnyUnsaved()).toBe(false)

    profileDirty = true
    unregisterProfile()
    expect(hasAnyUnsaved()).toBe(false)
  })

  it('provides typed router context to descendants and falls back safely without a provider', () => {
    const Consumer = defineComponent({
      setup() {
        const router = useRouter()
        return { router }
      },
      template: '<button @click="router.navigate(\'/jobs\')">{{ router.route.value.name }}</button>',
    })

    const navigate = vi.fn()
    const replace = vi.fn()
    const openSearch = vi.fn()
    const routePath = ref('/diaries')
    const route = computed(() => matchRoute(routePath.value))

    const Provider = defineComponent({
      components: { Consumer },
      setup() {
        provideRouter({ routePath, route, navigate, replace, openSearch })
      },
      template: '<Consumer />',
    })

    const wrapped = mount(Provider)
    expect(wrapped.text()).toBe('records')
    void wrapped.find('button').trigger('click')
    expect(navigate).toHaveBeenCalledWith('/jobs')

    history.replaceState(null, '', '/settings')
    const standalone = mount(Consumer)
    expect(standalone.text()).toBe('settings')
    void standalone.find('button').trigger('click')
    expect(location.pathname).toBe('/jobs')
  })
})

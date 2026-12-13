import { reactive } from 'vue'

export interface StudioShellState {
  desktop: boolean
  sidebarOpen: boolean
  contextReady: boolean
  toggleSidebar: () => void
  openSidebar: () => void
}

export const STUDIO_SHELL = reactive<StudioShellState>({
  desktop: false,
  sidebarOpen: false,
  contextReady: false,
  toggleSidebar: () => {},
  openSidebar: () => {},
})

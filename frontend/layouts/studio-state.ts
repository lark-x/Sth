import { reactive } from 'vue'

export type MobileChromeMode = 'tabs' | 'contextual'

export interface StudioShellState {
  desktop: boolean
  sidebarOpen: boolean
  contextReady: boolean
  headerSlotReady: boolean
  headerQuiet: boolean
  mobileChromeMode: MobileChromeMode
  mobileKeyboard: boolean
  toggleSidebar: () => void
  openSidebar: () => void
  openCoverDialog: () => void
}

export const STUDIO_SHELL = reactive<StudioShellState>({
  desktop: false,
  sidebarOpen: false,
  contextReady: false,
  headerSlotReady: false,
  headerQuiet: false,
  mobileChromeMode: 'tabs',
  mobileKeyboard: false,
  toggleSidebar: () => {},
  openSidebar: () => {},
  openCoverDialog: () => {},
})

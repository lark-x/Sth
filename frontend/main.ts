import { createApp } from 'vue'
import App from './App.vue'
import './theme.css'
import { installMobileViewportGuards } from './lib/ios-pwa'
import { registerServiceWorker } from './lib/pwa-sw'
import './workbench/reading'

installMobileViewportGuards()
registerServiceWorker()
createApp(App).mount('#app')

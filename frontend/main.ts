import { createApp } from 'vue'
import App from './App.vue'
import './theme.css'
import { installMobileViewportGuards } from './lib/ios-pwa'
import './workbench/reading'

installMobileViewportGuards()
createApp(App).mount('#app')

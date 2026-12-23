import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';

const apiOrigin = new URL(process.env.STH_DEV_API_ORIGIN || 'http://127.0.0.1:9321').origin;
const frontend = (path: string) => fileURLToPath(new URL(`./frontend/${path}`, import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('./web/', import.meta.url)),
  publicDir: false,
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: [
      // shadcn-vue CLI 生成的组件写成了 from "cn"，统一指回本地 cn 工具
      { find: /^cn$/, replacement: frontend('lib/utils.ts') },
      { find: /^@\//, replacement: frontend('') },
      { find: /^\/frontend\//, replacement: frontend('') },
    ],
  },
  server: {
    proxy: {
      '/api': {
        target: apiOrigin,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (request, incoming) => {
            // Preserve the backend's same-origin check when using Vite locally.
            if (incoming.headers.origin === `http://${incoming.headers.host}`) request.setHeader('Origin', apiOrigin);
          });
        },
      },
    },
  },
  build: {
    outDir: fileURLToPath(new URL('./frontend/dist/', import.meta.url)),
    emptyOutDir: true,
    assetsDir: 'vue',
    // The application CSP permits fonts from this origin, including the smallest CJK subsets.
    assetsInlineLimit: file => file.endsWith('.woff2') ? false : undefined,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replaceAll('\\', '/');
          if (!normalized.includes('/node_modules/')) return;
          if (/\/node_modules\/(vue|@vue\/|@vueuse\/)/.test(normalized)) return 'vendor-vue';
          if (/\/node_modules\/(prosemirror-[^/]+|orderedmap|rope-sequence|w3c-keyname)\//.test(normalized)) return 'vendor-editor';
          if (/\/node_modules\/(reka-ui|vue-sonner|clsx|tailwind-merge|class-variance-authority)\//.test(normalized)) {
            return 'vendor-ui';
          }
        },
      },
    },
  },
});

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

const frontend = (path: string) => fileURLToPath(new URL(`./frontend/${path}`, import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('./', import.meta.url)),
  plugins: [vue()],
  resolve: {
    alias: [
      { find: /^cn$/, replacement: frontend('lib/utils.ts') },
      { find: /^@\//, replacement: frontend('') },
      { find: /^\/frontend\//, replacement: frontend('') },
    ],
  },
  test: {
    environment: 'happy-dom',
    include: ['tests/frontend/**/*.test.ts'],
    restoreMocks: true,
    clearMocks: true,
    server: {
      deps: {
        inline: ['konsta'],
      },
    },
  },
});

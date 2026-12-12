import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

const PROSEMIRROR_DEDUPE = [
  'prosemirror-view',
  'prosemirror-state',
  'prosemirror-model',
  'prosemirror-transform',
  'prosemirror-keymap',
  'prosemirror-commands',
  'prosemirror-schema-list',
  'prosemirror-history',
  'prosemirror-dropcursor',
  'prosemirror-gapcursor',
  'prosemirror-tables',
]

export default defineConfig({
  plugins: [vue()],
  resolve: {
    dedupe: [...PROSEMIRROR_DEDUPE, '@tiptap/pm', '@tiptap/core'],
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/vitest.setup.ts'],
    passWithNoTests: true,
    testTimeout: 30000,
    hookTimeout: 30000,
    // 固定时区：日期相关断言在 CI(UTC) 与本地(Asia/Shanghai) 结果一致。
    env: { TZ: 'Asia/Shanghai' },
  },
})

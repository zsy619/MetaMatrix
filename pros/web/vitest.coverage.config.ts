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

/**
 * 覆盖率门禁（清单 v6 #93）。
 *
 * 单独一份配置，不影响主门禁 `npm test`：
 *  - 主门禁跑全量用例，关心「有没有挂」；
 *  - 覆盖率门禁只盯**有单测的纯逻辑模块**，要求行覆盖不低于阈值，
 *    防止这些模块被改出测试盲区。
 *
 * 用法：npm run test:coverage
 * 新增模块时：先写测试，再把文件加进 COVERED_FILES，最后按实际覆盖率定阈值。
 */
const COVERED_FILES = [
  'src/utils/rteCommandRegistry.ts',
  'src/utils/rteCommandBus.ts',
  'src/utils/rteKeymap.ts',
  'src/utils/rteMultiRanges.ts',
  'src/utils/rtePmSafe.ts',
  'src/utils/rteExternalContent.ts',
  'src/utils/rteBlockClipboard.ts',
  'src/utils/rtePerfMetrics.ts',
  'src/utils/rtePerfSession.ts',
  'src/utils/knowledgeTreeTypeahead.ts',
]

export default defineConfig({
  plugins: [vue()],
  resolve: {
    dedupe: [...PROSEMIRROR_DEDUPE, '@tiptap/pm', '@tiptap/core'],
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    passWithNoTests: true,
    testTimeout: 30000,
    hookTimeout: 30000,
    env: { TZ: 'Asia/Shanghai' },
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: './coverage',
      include: COVERED_FILES,
      thresholds: {
        perFile: true,
        lines: 80,
        functions: 80,
        branches: 70,
        statements: 80,
      },
    },
  },
})

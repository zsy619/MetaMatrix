import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const skinCss = readFileSync(new URL('./styles/telegram.dialogs.css', import.meta.url), 'utf8')
const editorVue = readFileSync(new URL('../RichTextEditor.vue', import.meta.url), 'utf8')
const portalsVue = readFileSync(new URL('./RtePortals.vue', import.meta.url), 'utf8')
const avPickVue = readFileSync(new URL('./RteAvPickDialog.vue', import.meta.url), 'utf8')
const globalCss = readFileSync(new URL('../../styles/telegram.css', import.meta.url), 'utf8')
const dialogIcons = readFileSync(new URL('../common/dialogIcons.ts', import.meta.url), 'utf8')
const libraryDeleteTs = readFileSync(new URL('../../utils/libraryDelete.ts', import.meta.url), 'utf8')
const knowledgeTreeVue = readFileSync(
  new URL('../knowledge/KnowledgeTree.vue', import.meta.url),
  'utf8',
)

/** 全部 RTE 自绘弹窗外壳类名（与 telegram.dialogs.css 的外壳选择器一一对应）。 */
const DIALOG_SHELLS = [
  '.rte-modal',
  '.rte-link-dialog',
  '.rte-table-dialog',
  '.rte-table-ops-sheet',
  '.rte-link-import-dialog',
  '.rte-note-dialog',
  '.rte-formula-dialog',
  '.rte-image-dialog',
  '.rte-attach-dialog',
  '.rte-print-preview-dialog',
  '.rte-md-import-dialog',
  '.rte-snippet-dialog',
  '.rte-qr-card',
  '.rte-cp-panel',
  '.rte-find-dialog',
  '.rte-pagesetup-modal',
  '.rte-mention-perm-modal',
  '.rte-crossdoc-modal',
  '.rte-optimize-dialog',
  '.rte-echarts-dialog',
]

describe('RTE 弹窗统一皮肤', () => {
  it('皮肤层在 editor.scoped / editor.global / telegram.ui 之后加载', () => {
    const scopedAt = editorVue.indexOf('rte/styles/editor.scoped.css')
    const globalAt = editorVue.indexOf('rte/styles/editor.global.css')
    const uiAt = editorVue.indexOf('rte/styles/telegram.ui.css')
    const dialogsAt = editorVue.indexOf('rte/styles/telegram.dialogs.css')
    expect(scopedAt).toBeGreaterThan(-1)
    expect(globalAt).toBeGreaterThan(scopedAt)
    expect(uiAt).toBeGreaterThan(globalAt)
    expect(dialogsAt).toBeGreaterThan(uiAt)
  })

  it('外壳统一为 12px 圆角 + 白底 + 规范投影', () => {
    expect(skinCss).toMatch(/--rte-dlg-radius:\s*12px/)
    expect(skinCss).toMatch(/--rte-dlg-shadow:\s*0 24px 64px rgba\(15, 23, 42, 0\.18\)/)
    expect(skinCss).toMatch(/background:\s*var\(--rte-dlg-surface\) !important/)
    expect(skinCss).toMatch(/border-radius:\s*var\(--rte-dlg-radius\) !important/)
  })

  it('遮罩统一为 rgba(0,0,0,.45) + blur(3px)', () => {
    expect(skinCss).toMatch(/--rte-dlg-backdrop:\s*rgba\(0, 0, 0, 0\.45\)/)
    expect(skinCss).toMatch(/--rte-dlg-blur:\s*3px/)
    expect(skinCss).toMatch(/backdrop-filter:\s*blur\(var\(--rte-dlg-blur\)\) !important/)
  })

  it('每个弹窗外壳类名都在统一选择器里', () => {
    const start = skinCss.indexOf('.rte-modal,')
    const end = skinCss.indexOf('.rte-qr-card .rte-tg-card')
    const shellBlock = skinCss.slice(start, end)
    expect(start).toBeGreaterThan(-1)
    for (const shell of DIALOG_SHELLS) {
      expect(shellBlock, shell + ' 未纳入统一外壳').toContain(shell + ',')
    }
  })

  it('标题 16px/600 左对齐，关闭按钮 28×28 / 8px 圆角', () => {
    expect(skinCss).toMatch(/\.rte-dlg-title\s*\{[^}]*font-size:\s*16px/)
    expect(skinCss).toMatch(/\.rte-dlg-title\s*\{[^}]*font-weight:\s*600/)
    expect(skinCss).toMatch(/\.rte-dlg-close\s*\{[^}]*width:\s*28px/)
    expect(skinCss).toMatch(/\.rte-dlg-close\s*\{[^}]*height:\s*28px/)
    expect(skinCss).toMatch(/\.rte-dlg-close\s*\{[^}]*border-radius:\s*8px/)
    // 旧的居中大标题不能留在规范里
    expect(skinCss).toMatch(/\.rte-table-title,[^}]*text-align:\s*left !important/)
  })

  it('底部动作区右对齐，按钮 36px / 88px / 12px 圆角', () => {
    expect(skinCss).toMatch(/\.rte-modal-actions\s*\{[^}]*justify-content:\s*flex-end !important/)
    expect(skinCss).toMatch(/--rte-dlg-btn-h:\s*36px/)
    expect(skinCss).toMatch(/--rte-dlg-btn-min:\s*88px/)
    expect(skinCss).toMatch(/--rte-dlg-btn-radius:\s*12px/)
    // 多按钮等分行例外不能被抹掉
    expect(skinCss).toMatch(/\.rte-modal-actions\.is-row\s*\{[^}]*display:\s*grid !important/)
  })

  it('插入图片 / 附件 / 音视频弹窗都补上了标题与关闭按钮', () => {
    expect(portalsVue).toMatch(/class="rte-dlg-title">插入图片</)
    expect(portalsVue).toMatch(/class="rte-dlg-title">选择附件</)
    expect(avPickVue).toMatch(/class="rte-dlg-title"/)
    // 每个标题栏都要配一个关闭按钮
    const heads = portalsVue.match(/class="rte-dlg-head/g)?.length ?? 0
    const closes = portalsVue.match(/class="rte-dlg-close"/g)?.length ?? 0
    expect(heads).toBeGreaterThan(0)
    expect(closes).toBeGreaterThanOrEqual(heads)
  })

  it('危险动作按钮用红色语义，并带删除图标', () => {
    expect(skinCss).toMatch(/\.rte-modal-danger\s*\{[^}]*color:\s*var\(--rte-tg-danger/)
    expect(skinCss).toMatch(/\.rte-modal-danger:hover:not\(:disabled\)\s*\{[^}]*background:\s*rgba\(245, 63, 63, 0\.08\)/)
    // 片段弹窗的「删除」不再是普通取消按钮
    expect(portalsVue).toMatch(/class="rte-modal-danger"[\s\S]{0,320}?IconDialogDelete/)
    // 素材库 / 图片库工具条上的「删除」也带图标
    expect(portalsVue).toMatch(/rte-library-delete[\s\S]{0,320}?IconDialogDelete/)
  })

  it('按钮图标统一 24×24 viewBox、1em 尺寸、currentColor', () => {
    expect(dialogIcons).toMatch(/viewBox: '0 0 24 24'/)
    expect(dialogIcons).toMatch(/width: '1em'/)
    expect(dialogIcons).toMatch(/stroke: 'currentColor'/)
    for (const name of ['IconDialogDelete', 'IconDialogPrint', 'IconDialogDownload', 'IconDialogCopy', 'IconDialogPlus', 'IconDialogLink']) {
      expect(dialogIcons, name + ' 未导出').toContain(`export const ${name}`)
    }
    // 不能引入 @element-plus/icons-vue（不是本项目依赖）
    expect(dialogIcons).not.toMatch(/from\s+'@element-plus\/icons-vue'/)
  })

  it('危险确认框：提示图标与确定按钮都是红色', () => {
    // Element Plus 2.x 的状态图标是 .el-message-box__status，旧版本是 .el-message-box__icon
    expect(globalCss).toMatch(/\.el-message-box\.rte-confirm-danger \.el-message-box__status,\s*\n?\.el-message-box\.rte-confirm-danger \.el-message-box__icon\s*\{[^}]*color:\s*var\(--tg-red\)/)
    expect(globalCss).toMatch(/\.el-message-box\.rte-confirm-danger \.el-message-box__btns \.el-button--primary\s*\{[^}]*background:\s*var\(--tg-red\)/)
  })

  it('删除类确认都挂了 danger 皮肤类', () => {
    expect(libraryDeleteTs).toContain("customClass: 'rte-confirm-danger'")
    // 清空回收站 / 移入回收站 / 彻底删除
    expect(knowledgeTreeVue.match(/customClass: 'rte-confirm-danger'/g)?.length ?? 0).toBe(3)
  })
})

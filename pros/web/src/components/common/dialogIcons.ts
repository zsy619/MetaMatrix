import { h, type Component } from 'vue'

/**
 * 弹窗内「功能按钮」的线稿图标。
 *
 * 设计约束：
 * - 24×24 viewBox，路径按 ~20×20 墨高绘制，与 `rteToolbarIcons.ts` 同一套画法；
 * - `width/height: 1em`：图标随所在容器的 font-size 缩放，
 *   按钮里（13px）就是 13px，Element Plus 的 `.el-icon`（24px）里就是 24px，
 *   不需要为每个场景单独写尺寸；
 * - `currentColor`：跟随按钮文字色，危险按钮染红时图标自动跟着变红；
 * - 不引入 @element-plus/icons-vue（它不是本项目依赖），避免幽灵依赖。
 */
function svgIcon(paths: string[]): Component {
  return {
    name: 'DialogSvgIcon',
    inheritAttrs: false,
    render() {
      return h(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: '1em',
          height: '1em',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': 1.7,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          xmlns: 'http://www.w3.org/2000/svg',
          'aria-hidden': 'true',
          focusable: 'false',
          ...(this.$attrs || {}),
        },
        paths.map((d) => h('path', { d })),
      )
    },
  }
}

/** 删除 / 危险操作（垃圾桶）。 */
export const IconDialogDelete = svgIcon([
  'M4 7h16',
  'M9 7V4h6v3',
  'M6 7l1 13h10l1-13',
  'M10 11v6',
  'M14 11v6',
])

/** 打印。 */
export const IconDialogPrint = svgIcon([
  'M7 9V3h10v6',
  'M6 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1',
  'M7 14h10v7H7z',
])

/** 下载 / 导出。 */
export const IconDialogDownload = svgIcon(['M12 3v12', 'M7 11l5 5 5-5', 'M4 20h16'])

/** 复制。 */
export const IconDialogCopy = svgIcon(['M9 9h11v11H9z', 'M5 15V4h10'])

/** 新建 / 新增。 */
export const IconDialogPlus = svgIcon(['M12 5v14', 'M5 12h14'])

/** 插入链接。 */
export const IconDialogLink = svgIcon([
  'M10.5 13.5a4 4 0 0 0 5.7 0l2.3-2.3a4 4 0 1 0-5.7-5.7L11.6 6.7',
  'M13.5 10.5a4 4 0 0 0-5.7 0l-2.3 2.3a4 4 0 1 0 5.7 5.7l1.2-1.2',
])

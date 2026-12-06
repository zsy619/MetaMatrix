/**
 * 导入 / 导出菜单的图标映射。
 *
 * 设计规则（AGENTS.md §5）：图标统一走系统图标库（`IconPicker` 的数据源），
 * 与知识库节点、画布图标、项目图标同源。系统图标库本身是**彩色**字符，
 * 因此这里直接用彩色字符渲染、**不加背景底板**，一条菜单项配一个能描述内容的图标。
 *
 * 选图原则：
 * - 用「文件形态」区分格式（HTML 网页 / 纯文本页 / Markdown 标记 / 图片框 /
 *   红皮 PDF / 蓝皮 Word / 打包盒 / 书堆）；
 * - 用「动作语义」区分复制与导出（剪贴板 = 复制、收件箱 = 导入、放大镜 = 预览）。
 *
 * 每个字符都必须真实存在于系统图标库（`ICON_SEARCH`），否则会渲染成豆腐块；
 * `rteExportMenuIcons.test.ts` 对此有断言。
 */

/** 导出菜单项 → 图标字符。 */
export const EXPORT_MENU_ICONS = {
  /** 复制为 HTML（飞书）：剪贴板 = 复制动作。 */
  copyFeishu: '📋',
  /** 导出 HTML：地球 = 网页形态。 */
  html: '🌐',
  /** 导出纯文本：单页文档。 */
  text: '📄',
  /** 导出 Markdown：标记符号 = 标记语言。 */
  markdown: '🔣',
  /** 导出图片：相框。 */
  image: '🖼️',
  /** 导出 PDF：红色封皮（与 Word 的蓝封皮区分）。 */
  pdf: '📕',
  /** 导出 Word：蓝色封皮。 */
  word: '📘',
  /** 导出单文件 HTML：打包盒 = 自包含归档。 */
  singleFile: '📦',
  /** 导出 EPUB：书堆 = 电子书。 */
  epub: '📚',
} as const

/** 导入菜单项 → 图标字符。 */
export const IMPORT_MENU_ICONS = {
  /** 导入文档：收件箱 = 收进来。 */
  document: '📥',
  /** 导入链接：链条。 */
  link: '🔗',
  /** Markdown 实时预览：放大镜 = 看一眼。 */
  markdownPreview: '👀',
} as const

export type ExportMenuIconKey = keyof typeof EXPORT_MENU_ICONS
export type ImportMenuIconKey = keyof typeof IMPORT_MENU_ICONS

/** 菜单图标统一尺寸（px）。比正文图标略大，菜单行高 13px 时视觉不压行。 */
export const RTE_MENU_ICON_SIZE = 15

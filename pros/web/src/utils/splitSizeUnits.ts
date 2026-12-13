/**
 * 分屏左栏宽度的**单位**回归测试（清单 004）。
 *
 * 背景：曾经把 `splitRatio` 写成 52，意图是「52%」。
 * 但 element-plus 的 el-splitter 的 `size` 传**数字**时是**像素**，
 * 只有带 "%" 后缀才是百分比（见它的 useSize 实现：
 * `isPct(itemSize)` 才走 `getPct`，否则 `num / containerSize`）。
 *
 * 结果：52 被当成 52px，左栏被压成一条，右栏吃掉全部宽度 ——
 * 浏览器实测 left.width=52 / right.width=948。
 *
 * 这里直接复刻 el-splitter 的换算逻辑，锁住「数字 = 像素」这个事实，
 * 防止有人把默认值改回百分制的直觉写法。
 */

/** 与 element-plus useSize 相同的判定：带 "%" 才当百分比。 */
export function isPercentSize(size: number | string): boolean {
  return typeof size === 'string' && size.endsWith('%')
}

/**
 * 把 panel 的 size 换算成占容器的比例（与 el-splitter useSize 一致）。
 *
 * @param size 数字（像素）或带 "%" 的字符串
 * @param containerSize 容器像素宽
 */
export function sizeToRatio(size: number | string, containerSize: number): number {
  if (containerSize <= 0) return 0
  if (isPercentSize(size)) return Number(String(size).slice(0, -1)) / 100
  return Number(size) / containerSize
}

/** 分屏主区可用的像素宽度（粗略）：视口宽 - 目录树宽 - 余量。 */
export function splitContainerWidth(viewportWidth: number, treeWidth: number): number {
  return Math.max(0, viewportWidth - treeWidth - 24)
}

/**
 * 算出分屏左栏的实际像素宽度（el-splitter 的行为）。
 *
 * 两个 panel：左栏 `size` + 右栏（未指定 size → 与左栏平分剩余空间）。
 */
export function resolvedSplitLeftWidth(
  leftSize: number | string,
  containerWidth: number,
): number {
  const ratio = sizeToRatio(leftSize, containerWidth)
  return Math.round(ratio * containerWidth)
}

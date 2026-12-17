/**
 * 把目标滚进它自己的滚动容器，不调用 scrollIntoView。
 * scrollIntoView 会连带滚动外层页面，标题跳转和评论定位时整页会跟着晃。
 */
export function scrollWithinContainer(
  el: HTMLElement | null | undefined,
  block: 'start' | 'center' | 'nearest' = 'nearest',
  behavior: ScrollBehavior = 'auto',
  margin = 0,
) {
  if (!(el instanceof HTMLElement)) return
  let parent = el.parentElement
  while (parent) {
    const style = getComputedStyle(parent)
    const canY = /(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight + 1
    if (canY) {
      const pr = parent.getBoundingClientRect()
      const er = el.getBoundingClientRect()
      let delta = 0
      if (block === 'center') delta = er.top + er.height / 2 - (pr.top + pr.height / 2)
      else if (block === 'start') delta = er.top - pr.top
      else if (er.top < pr.top + margin) delta = er.top - pr.top - margin
      else if (er.bottom > pr.bottom - margin) delta = er.bottom - pr.bottom + margin
      if (delta) parent.scrollTo({ top: parent.scrollTop + delta, behavior })
      return
    }
    parent = parent.parentElement
  }
}

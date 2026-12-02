// @vitest-environment happy-dom
/**
 * 导出剔除选项（批注 / 版本标记 / 在场人）。
 */
import { describe, expect, it } from 'vitest'
import {
  applyExportCleanOptions,
  exportCleanStyleText,
  prepareExportHtml,
  withExportCleanStyles,
} from './rteExportPrep'

const DIRTY_HTML =
  '<p>正文<span data-comment-thread="t-1" class="rte-comment-anchor">被评论的文字</span>' +
  '<span data-annotation="true" class="rte-annotation" data-note-type="重要">被注释的文字</span></p>' +
  '<p class="rte-rev-added rte-rev-changed">被改过的段落</p>' +
  '<span class="collaboration-carets__caret"></span>' +
  '<span class="collaboration-carets__label">张三</span>'

describe('导出剔除选项', () => {
  it('默认剔除批注、版本标记与在场人，但保留正文文字', () => {
    const html = prepareExportHtml(DIRTY_HTML, {})
    expect(html).not.toContain('data-comment-thread')
    expect(html).not.toContain('data-annotation')
    expect(html).not.toContain('rte-rev-added')
    expect(html).not.toContain('collaboration-carets')
    expect(html).toContain('被评论的文字')
    expect(html).toContain('被注释的文字')
    expect(html).toContain('被改过的段落')
  })

  it('不传选项时保持历史行为，不做任何剔除', () => {
    const html = prepareExportHtml(DIRTY_HTML)
    expect(html).toContain('data-comment-thread="t-1"')
    expect(html).toContain('data-annotation')
  })

  it('keepComments 打开后保留批注标记', () => {
    const html = prepareExportHtml(DIRTY_HTML, { keepComments: true })
    expect(html).toContain('data-comment-thread="t-1"')
    expect(html).toContain('data-annotation')
    // 版本与在场人仍然剔除
    expect(html).not.toContain('rte-rev-added')
    expect(html).not.toContain('collaboration-carets')
  })

  it('applyExportCleanOptions 返回剔除数量', () => {
    const root = document.createElement('div')
    root.innerHTML = DIRTY_HTML
    const stats = applyExportCleanOptions(root)
    expect(stats.comments).toBe(2)
    expect(stats.revisions).toBe(1)
    expect(stats.presence).toBe(2)
    expect(root.querySelectorAll('.rte-rev-added')).toHaveLength(0)
  })

  it('栅格化用的临时样式覆盖三类噪音，并在结束后移除', async () => {
    const css = exportCleanStyleText()
    expect(css).toContain('.collaboration-carets__caret')
    expect(css).toContain('.rte-rev-added')
    expect(css).toContain('.rte-comment-anchor')

    await withExportCleanStyles(undefined, async () => {
      expect(document.getElementById('rte-export-clean-styles')).not.toBeNull()
    })
    expect(document.getElementById('rte-export-clean-styles')).toBeNull()
  })

  it('keepPresence 打开后临时样式不再隐藏协作光标', () => {
    const css = exportCleanStyleText({ keepPresence: true })
    expect(css).not.toContain('.collaboration-carets__caret')
    expect(css).toContain('.rte-comment-anchor')
  })
})

import { Mark, mergeAttributes } from '@tiptap/core'
import { suggestionColor } from '../utils/rteSuggestions'

type SuggestionFormatAttrs = {
  id?: string
  groupId?: string
  authorId?: string
  authorName?: string
  createdAt?: string
  /** 接受后要加上的标签，逗号分隔，如 "strong,em"。 */
  tags?: string
}

function suggestionFormatAttributes() {
  return {
    id: {
      default: '',
      parseHTML: (element: HTMLElement) => element.getAttribute('data-suggestion-id') || '',
      renderHTML: (attrs: SuggestionFormatAttrs) => (attrs.id ? { 'data-suggestion-id': attrs.id } : {}),
    },
    groupId: {
      default: '',
      parseHTML: (element: HTMLElement) => element.getAttribute('data-suggestion-group') || '',
      renderHTML: (attrs: SuggestionFormatAttrs) =>
        attrs.groupId ? { 'data-suggestion-group': attrs.groupId } : {},
    },
    authorId: {
      default: '',
      parseHTML: (element: HTMLElement) => element.getAttribute('data-author-id') || '',
      renderHTML: (attrs: SuggestionFormatAttrs) => (attrs.authorId ? { 'data-author-id': attrs.authorId } : {}),
    },
    authorName: {
      default: '',
      parseHTML: (element: HTMLElement) => element.getAttribute('data-author-name') || '',
      renderHTML: (attrs: SuggestionFormatAttrs) => {
        const name = attrs.authorName || ''
        return name ? { 'data-author-name': name, title: name } : {}
      },
    },
    createdAt: {
      default: '',
      parseHTML: (element: HTMLElement) => element.getAttribute('data-created-at') || '',
      renderHTML: (attrs: SuggestionFormatAttrs) =>
        attrs.createdAt ? { 'data-created-at': attrs.createdAt } : {},
    },
    tags: {
      default: '',
      parseHTML: (element: HTMLElement) => element.getAttribute('data-suggestion-tags') || '',
      renderHTML: (attrs: SuggestionFormatAttrs) =>
        attrs.tags ? { 'data-suggestion-tags': attrs.tags } : {},
    },
  }
}

/**
 * 条 013：格式变更建议标记。
 * 正文里存 <span data-suggestion="format" data-suggestion-tags="strong">文字</span>，
 * 接受 = 给文字套上 <strong>，拒绝 = 只去掉 span。
 */
export const SuggestionFormat = Mark.create({
  name: 'suggestionFormat',
  inclusive: false,
  addAttributes() {
    return suggestionFormatAttributes()
  },
  parseHTML() {
    return [{ tag: 'span[data-suggestion="format"]' }]
  },
  renderHTML({ HTMLAttributes }) {
    const color = suggestionColor(HTMLAttributes['data-author-id'] || '')
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        class: 'rte-suggestion rte-suggestion-format',
        'data-suggestion': 'format',
        style: `color:${color};background-color:${color}1a;border-bottom:2px dashed ${color}`,
      }),
      0,
    ]
  },
})

/**
 * 表节点的「命名区域」属性。
 *
 * 命名区域必须**跟着表走**（存在表节点属性里，而不是插件 state）：
 *  - 排序 / 筛选 / 校验是视图态，刷新即失效——这是有意的；
 *  - 但命名区域是**公式的一部分**：=SUM(销售额) 里的「销售额」必须长期有效，
 *    否则公式会莫名其妙变成 #NAME?。
 *
 * 序列化走表节点的 data-named-ranges 属性（HTML 往返不丢）。
 */

import { Table } from '@tiptap/extension-table'
import {
  NAMED_RANGES_ATTR,
  normalizeNamedRanges,
  parseNamedRanges,
  stringifyNamedRanges,
  type TableNamedRange,
} from '../utils/rteTableNamedRange'

/** 带命名区域属性的表节点。 */
export const RteTable = Table.extend({
  addAttributes() {
    return {
      ...(this.parent?.() ?? {}),
      [NAMED_RANGES_ATTR]: {
        default: null as TableNamedRange[] | null,
        parseHTML: (element: HTMLElement) => {
          const raw = element.getAttribute('data-named-ranges')
          const list = parseNamedRanges(raw)
          return list.length ? list : null
        },
        renderHTML: (attributes: Record<string, unknown>) => {
          const list = normalizeNamedRanges(
            (attributes[NAMED_RANGES_ATTR] as TableNamedRange[] | null | undefined) ?? undefined,
          )
          if (!list.length) return {}
          return { 'data-named-ranges': stringifyNamedRanges(list) }
        },
      },
    }
  },
})


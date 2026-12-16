import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type TableToolsDeps = {
  icon: (key: string) => Component | undefined
  /** 当前表格是否开了斑马纹 */
  tableZebraOn: () => boolean
  /** 光标是否在表格里（表格类工具据此禁用） */
  inTable: () => boolean
  /** 表头是否冻结 */
  tableHeaderSticky: () => boolean
  /** 首列是否冻结 */
  tableColSticky: () => boolean
  copyCurrentTable: (format: 'csv') => Promise<void>
  toggleTableZebra: () => void
  runTableOp: (op: string) => void
  toggleTableHeaderSticky: () => void
  toggleTableColSticky: () => void
  promptTableRowFilter: () => Promise<void>
}

/** 表格工具（导出 CSV、斑马纹、均分列、求和、排序、行列、冻结、筛选）。 */
export function createTableTools(deps: TableToolsDeps): RteToolbarTool[] {
  const icon = deps.icon

  return [
    {
      key: 'tableCsv',
      label: '导出表',
      title: '把当前表格复制成 CSV',
      icon: 'CSV',
      iconComp: icon('table'),
      run: () => {
        void deps.copyCurrentTable('csv')
      },
    },
    {
      key: 'tableZebra',
      label: '斑马纹',
      title: deps.tableZebraOn() ? '斑马纹已开启，再点一次关闭' : '隔行底色只用于显示',
      icon: '斑马',
      iconComp: icon('zebra'),
      run: deps.toggleTableZebra,
      active: () => deps.tableZebraOn(),
      disabled: () => !deps.inTable(),
    },
    {
      key: 'tableEqual',
      label: '均分列',
      title: '把当前表格的列宽均分，一步撤销',
      icon: '均',
      iconComp: icon('equalColumns'),
      run: () => deps.runTableOp('equal-cols'),
      disabled: () => !deps.inTable(),
    },
    {
      key: 'tableFormula',
      label: '求和',
      title: '在当前格对上方的数字求和',
      icon: 'Σ',
      iconComp: icon('sigma'),
      run: () => deps.runTableOp('cell-formula'),
      disabled: () => !deps.inTable(),
    },
    {
      key: 'tableSort',
      label: '升序',
      title: '按当前列从小到大排序',
      icon: '序',
      iconComp: icon('sortAsc'),
      run: () => deps.runTableOp('sort-asc'),
      disabled: () => !deps.inTable(),
    },
    {
      key: 'tableStruct',
      label: '行列',
      title: '插入行、删除行、合并、拆分、表头和降序',
      icon: '表',
      iconComp: icon('table'),
      kind: 'presetMenu',
      presetOptions: [
        { id: 'row-after', label: '向下插入行' },
        { id: 'del-row', label: '删除行' },
        { id: 'merge', label: '合并单元格' },
        { id: 'split', label: '拆分单元格' },
        { id: 'header', label: '切换表头行' },
        { id: 'sort-desc', label: '按列降序' },
      ],
      applyPreset: (id: string) => deps.runTableOp(id),
      disabled: () => !deps.inTable(),
    },
    {
      key: 'tableSticky',
      label: '冻结表头',
      title: deps.tableHeaderSticky() ? '表头冻结已开启，再点一次关闭' : '滚动时表头保持可见',
      icon: '表头',
      iconComp: icon('freezeHeader'),
      run: deps.toggleTableHeaderSticky,
      active: () => deps.tableHeaderSticky(),
    },
    {
      key: 'tableColSticky',
      label: '冻结首列',
      title: deps.tableColSticky() ? '首列冻结已开启，再点一次关闭' : '横向滚动时首列保持可见',
      icon: '首列',
      iconComp: icon('freezeColumn'),
      run: deps.toggleTableColSticky,
      active: () => deps.tableColSticky(),
    },
    {
      key: 'tableFilter',
      label: '筛选',
      title: '按文字隐藏不匹配的表格行',
      icon: '▽',
      iconComp: icon('table'),
      run: () => {
        void deps.promptTableRowFilter()
      },
    },
  ]
}

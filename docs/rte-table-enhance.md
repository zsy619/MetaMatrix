# 表格能力增强（列宽 / 排序 / 筛选 / 校验 / 命名区域 + 增强条与两个面板）

对应《知识库 / 富文本优化 100 条清单》第 21 / 22 / 23 / 24 / 30 条。

## 一句话结论

五条能力已经落在 `pros/web/src/utils/rteTable*.ts` 与
`pros/web/src/extensions/rteTableEnhance.ts`，**排序、筛选、校验是视图态，不写文档**；
排序、筛选、校验、命名区域四条现在都有**可见入口**：
`RteTableEnhanceBar.vue`（浮在表格下方）
+ `RteTableValidatePanel.vue`（校验规则）
+ `RteTableNamedRangePanel.vue`（命名区域）。

## 界面结构

- `pros/web/src/components/rte/RteTableEnhanceBar.vue`——增强条。
  光标进表格时出现，**浮在表格下方**（表格上方留给公式栏，两者不抢位置）。
  控件：升序 / 降序 / 当前列 / 筛选输入框（包含）/ 校验 / 清除。
  「校验」按钮带**不合规数量**角标。
- `pros/web/src/components/rte/RteTableValidatePanel.vue`——校验规则编辑面板。
  每条规则 = 列 + 类型（必填 / 取值范围 / 格式）+ 参数 + 自定义提示；
  改完立刻生效，底部实时显示「当前 N 处不合规」。
- `pros/web/src/components/rte/RteTableNamedRangePanel.vue`——命名区域编辑面板。
  每条区域 = 名字 + 起始格 + 结束格；「用当前格」一键填当前光标所在格；
  名字长得像单元格地址（A1 / AB12）会被拦下。
- 挂载点：`pros/web/src/components/rte/RteDocumentBody.vue`。
- 纯逻辑：`pros/web/src/utils/rteTableEnhanceBar.ts`（工具条）、
  `pros/web/src/utils/rteTableValidateRules.ts`（规则表单 ↔ 内核规则）、
  `pros/web/src/utils/rteTableNamedRange.ts`（命名区域：解析 / 规范化 / 名字表）。

## 校验规则怎么配

- **必填**：无参数；空格判为空。
- **取值范围**：下限 / 上限，至少填一个；非数字判不合规；下限大于上限在面板里直接报错。
- **格式**：正则表达式；非法正则只提示、不判红。

- 规则 key = `列号:类型`，同一列同一类型只保留一条，新的覆盖旧的。
- 填错的规则**不写进内核**（面板里红字提示），其它规则照常生效。
- 规则是**视图态**：存在插件 state 里，刷新页面即失效。

## 命名区域（跟表走，不是视图态）

- 命名区域挂在**表节点属性** `namedRanges` 上，序列化成 `data-named-ranges`，
  HTML 往返不丢——它必须长期有效，否则 `=SUM(销售额)` 会突然变成 `#NAME?`。
- 公式引擎（`pros/web/src/utils/rteTableFormula.ts`）：
  - 词法支持中文标识符；
  - 解析器遇到「不是单元格地址的标识符」就查名字表，命中即当区域；
  - `evaluateFormula` / `evaluateTableFormulas` / `recalculateTable`
    都有可选的 `names` 参数，不传就是老行为（名字报 `#NAME?`）。
- 重算链路（`rteTableFormulaOps.ts`、`RteTableFormulaBar.vue`）三处都传了当前表的命名区域。
- 名字**不能长得像单元格地址**（A1 / AB12）——否则公式里名字和地址分不清。
- 区域只能引用**本表**；跨表引用没做。

## 关键约定

- 排序、筛选条件都存在插件 state（`tableEnhanceKey`）里，**不进文档**；
  保存、导出、协同、版本对比看到的仍是作者排好的顺序。
- 校验规则同理是视图态，不合规的格子由
  `pros/web/src/extensions/rteTableEnhance.ts` 打红边 + 浅红底。
- 列宽写进单元格的 `colwidth` 属性（TipTap 官方约定），
  导出 HTML 时额外补 `style="width: Npx"`，换阅读器也不丢宽度。
- 校验只读不算：`validateTable()` 返回问题清单，画不画标记由视图层决定。

## 集成点（主线要做）

1. `src/components/rte/composables/useRteExtensions.ts`：
   - 扩展数组里加 `RteTableEnhance`；
   - `RteTable.configure({ resizable: true, handleWidth: 8, View: RteTableEnhanceView })`
     —— 把 `View: RteTableView` 换成 `View: RteTableEnhanceView`。
     **不换也能用**：排序方向、筛选、校验照常工作，只是行不会在界面上重排
     （不换时插件不会动 DOM，避免被 PM 当成外部改动读回文档）。
     `RteTable` 是 `Table` 的扩展版，多了 `namedRanges` 属性（命名区域跟表走）。
2. 工具栏入口（可选）：
   - 排序：`sortTable(editor, colIndex)`（三态循环）、`clearTableSort(editor)`
   - 筛选：`filterTable(editor, conditions)`、`clearTableFilter(editor)`、
     `tableVisibleRowCount(editor)` 取「已筛选 x / y 行」
   - 校验：`setTableValidationRules(editor, rules)`、`validateTable(editor, rules)`
   - 列宽：`setColumnWidth(editor, colIndex, width)`、`readColumnWidths(table)`

## 筛选 UI 挂点（已接线）

表格上方自带一条自绘提示条（`已筛选 x / y 行` + 「清除筛选」），
由插件以 widget 装饰渲染，样式取 `--tg-*` 令牌。
完整筛选面板用 `TABLE_FILTER_OPS` 拼条件后调 `filterTable()`；
当前增强条里做的是**「按当前列包含」**这一档，完整面板仍未做。

## 单测

```bash
cd pros/web && npx vitest run \
  src/utils/rteTableWidth.test.ts \
  src/utils/rteTableSort.test.ts \
  src/utils/rteTableFilter.test.ts \
  src/utils/rteTableValidate.test.ts \
  src/utils/rteTableNamedRange.test.ts \
  src/extensions/rteTableEnhance.test.ts \
  src/utils/rteTableEnhanceBar.test.ts \
  src/utils/rteTableValidateRules.test.ts \
  src/utils/rteTableFormula.named.test.ts \
  src/utils/rteTableNamedRange.test.ts \
  src/components/rte/RteTableValidatePanel.test.ts \
  src/components/rte/RteTableNamedRangePanel.test.ts
```

## 已知边界

- 排序是 DOM 行重排：编辑排序中的表格时，行会随输入重新排一次，光标仍在原行。
- 筛选隐藏的是行（`display:none`），行仍在文档里，导出、打印按原样输出。
- 校验规则目前只支持单列单规则（必填 / 范围 / 正则），跨列规则未做。
- 命名区域只能引用**本表**；名字改成 A1 这种像地址的写法会被拒绝（防歧义）。
- 公式里引用命名区域后，区域改名会让旧公式变成 `#NAME?`——改名属于改文档，会进版本记录。

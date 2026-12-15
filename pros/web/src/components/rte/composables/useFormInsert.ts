/**
 * 插入表单控件（单选 / 复选 / 文本 / 下拉 / 多行文本 / 数字 / 日期 / 日期时间 / 开关）。
 *
 * 从 `RichTextEditor.vue` 搬出来的整块（原本 5131–5185 行）。
 * 行为一个字没改，只是换了个文件住。
 *
 * 九个函数原本完全同构（插入 → 关掉三个菜单），这里用工厂生成，
 * **导出的函数名与签名保持不变**，所以 `provideRteBindings` 那边的引用不用改。
 */
import type { Ref } from 'vue'
import type { Editor } from '@tiptap/core'

export function useFormInsert(deps: {
  editor: Ref<Editor | undefined>
  /** 关掉「表单」「更多 → 表单」「更多」三个菜单。 */
  closeFormMenus: () => void
}) {
  /** 生成「插入某个表单控件」的函数：插入后关掉相关菜单。 */
  function makeInserter(insert: (ed: Editor) => void) {
    return () => {
      const ed = deps.editor.value
      if (ed) insert(ed)
      deps.closeFormMenus()
    }
  }

  const insertFormRadio = makeInserter((ed) => {
    ed.chain().focus().insertFormRadioGroup().run()
  })
  const insertFormCheckbox = makeInserter((ed) => {
    ed.chain().focus().insertFormCheckboxGroup().run()
  })
  const insertFormText = makeInserter((ed) => {
    ed.chain().focus().insertFormTextInput().run()
  })
  const insertFormSelect = makeInserter((ed) => {
    ed.chain().focus().insertFormSelect().run()
  })
  const insertFormTextarea = makeInserter((ed) => {
    ed.chain().focus().insertFormTextarea().run()
  })
  const insertFormNumber = makeInserter((ed) => {
    ed.chain().focus().insertFormNumberInput().run()
  })
  const insertFormDate = makeInserter((ed) => {
    ed.chain().focus().insertFormDateInput({ kind: 'date' }).run()
  })
  const insertFormDateTime = makeInserter((ed) => {
    ed.chain().focus().insertFormDateInput({ kind: 'datetime' }).run()
  })
  const insertFormSwitch = makeInserter((ed) => {
    ed.chain().focus().insertFormSwitch().run()
  })

  return {
    insertFormRadio,
    insertFormCheckbox,
    insertFormText,
    insertFormSelect,
    insertFormTextarea,
    insertFormNumber,
    insertFormDate,
    insertFormDateTime,
    insertFormSwitch,
  }
}

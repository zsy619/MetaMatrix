import { ref } from 'vue'

/** 颜色与高亮菜单的局部 UI 状态；菜单间的互斥策略留在根组件。 */
export function useColorMenuState() {
  const colorOpen = ref(false)
  const highlightOpen = ref(false)
  const moreColorOpen = ref(false)
  const moreHighlightOpen = ref(false)
  const customColorOpen = ref(false)
  const customColorHex = ref('#165dff')
  const customHighlightOpen = ref(false)
  const customHighlightHex = ref('#FFF3BF')
  const highlightHoverLabel = ref('')
  const colorHoverLabel = ref('')

  return {
    colorOpen,
    highlightOpen,
    moreColorOpen,
    moreHighlightOpen,
    customColorOpen,
    customColorHex,
    customHighlightOpen,
    customHighlightHex,
    highlightHoverLabel,
    colorHoverLabel,
  }
}

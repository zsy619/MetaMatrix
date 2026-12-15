import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type ImageToolsDeps = {
  icon: (key: string) => Component | undefined
  insertImage: () => void
  isImageNodeSelected: () => boolean
  replaceImageByUrl: () => Promise<void>
  promptImageAlt: () => Promise<void>
}

/** 图片插入与基础操作工具；选中态与动作由编辑器根组件注入。 */
export function createImageTools(deps: ImageToolsDeps): RteToolbarTool[] {
  const icon = deps.icon

  return [
    {
      key: 'image',
      label: '图片',
      title: '插入图片，也可直接粘贴',
      icon: '🖼',
      iconComp: icon('image'),
      run: deps.insertImage,
    },
    {
      key: 'imageLayout',
      label: '排法',
      title: '图片居中、居左、居右或环绕',
      icon: '▢',
      iconComp: icon('image'),
      kind: 'imageLayout',
      active: () => deps.isImageNodeSelected(),
    },
    {
      key: 'imageReplace',
      label: '换图',
      title: '替换选中图片，保留题注和裁剪',
      icon: '↻',
      iconComp: icon('image'),
      run: () => void deps.replaceImageByUrl(),
      disabled: () => !deps.isImageNodeSelected(),
    },
    {
      key: 'imageAlt',
      label: '替代文本',
      title: '给选中图片写替代文本',
      icon: 'Alt',
      iconComp: icon('image'),
      run: () => void deps.promptImageAlt(),
      disabled: () => !deps.isImageNodeSelected(),
    },
  ]
}

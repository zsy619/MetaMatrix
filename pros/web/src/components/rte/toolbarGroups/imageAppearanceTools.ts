import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type Preset = { value: string; label: string }

type ImageAppearanceToolsDeps = {
  icon: (key: string) => Component | undefined
  radiusPresets: ReadonlyArray<Preset>
  shadowPresets: ReadonlyArray<Preset>
  borderPresets: ReadonlyArray<Preset>
  isImageNodeSelected: () => boolean
  currentImageAttr: (name: string) => string
  setImageBorderRadius: (value: string) => void
  setImageBoxShadow: (value: string) => void
  setImageBorderStyle: (value: string) => void
}

const toOptions = (presets: ReadonlyArray<Preset>) =>
  presets.map((opt) => ({ id: opt.value, label: opt.label }))

/** 图片外观预设工具（圆角、阴影、边框）；仅选中图片时可用。 */
export function createImageAppearanceTools(deps: ImageAppearanceToolsDeps): RteToolbarTool[] {
  const icon = deps.icon

  return [
    {
      key: 'imageRadius',
      label: '圆角',
      title: '给选中图片加圆角',
      icon: '圆',
      iconComp: icon('image'),
      kind: 'presetMenu',
      presetOptions: toOptions(deps.radiusPresets),
      applyPreset: deps.setImageBorderRadius,
      currentPreset: () => deps.currentImageAttr('borderRadius'),
      disabled: () => !deps.isImageNodeSelected(),
    },
    {
      key: 'imageShadow',
      label: '阴影',
      title: '给选中图片加阴影',
      icon: '影',
      iconComp: icon('image'),
      kind: 'presetMenu',
      presetOptions: toOptions(deps.shadowPresets),
      applyPreset: deps.setImageBoxShadow,
      currentPreset: () => deps.currentImageAttr('boxShadow'),
      disabled: () => !deps.isImageNodeSelected(),
    },
    {
      key: 'imageBorder',
      label: '边框',
      title: '给选中图片加边框',
      icon: '框',
      iconComp: icon('image'),
      kind: 'presetMenu',
      presetOptions: toOptions(deps.borderPresets),
      applyPreset: deps.setImageBorderStyle,
      currentPreset: () => deps.currentImageAttr('borderStyle'),
      disabled: () => !deps.isImageNodeSelected(),
    },
  ]
}

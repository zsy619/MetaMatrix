/**
 * 条 84：归档（目录收起）与撤回发布（发布策略）双轨文案。
 * 归档只影响左侧目录可见性；撤回发布只改治理阶段，不移动节点。
 */

export type ArchivePublishAction = 'archive' | 'unarchive' | 'retract_publish'

export const ARCHIVE_MENU_LABEL = '移入归档区'
export const UNARCHIVE_MENU_LABEL = '移出归档区'
export const ARCHIVE_SUCCESS = '已移入归档区（目录收起，发布状态不变）'
export const UNARCHIVE_SUCCESS = '已移出归档区（回到目录，发布状态不变）'

export const ARCHIVE_VIEW_BANNER =
  '归档区只是目录收起，不影响发布状态。若要对访客不可见，请打开文档「治理策略」使用「撤回发布」。'

export const RETRACT_PUBLISH_LABEL = '撤回发布'
export const RETRACT_PUBLISH_HINT =
  '撤回发布只改发布策略，不会把节点移入归档区。'
export const RETRACT_PUBLISH_SUCCESS = '已撤回发布（节点仍在目录，未移入归档）'

export const ARCHIVE_VS_PUBLISH_NOTE =
  '「移入归档区」= 左侧目录收起；「撤回发布」= 发布策略回退。二者独立，互不替代。'

export function archivePublishActionLabel(action: ArchivePublishAction): string {
  switch (action) {
    case 'archive':
      return ARCHIVE_MENU_LABEL
    case 'unarchive':
      return UNARCHIVE_MENU_LABEL
    case 'retract_publish':
      return RETRACT_PUBLISH_LABEL
  }
}

/** 是否只改目录收起（不碰发布状态）。 */
export function isArchiveDirectoryOnly(action: ArchivePublishAction): boolean {
  return action === 'archive' || action === 'unarchive'
}

/** 是否改发布策略（不移动归档）。 */
export function affectsPublishStatus(action: ArchivePublishAction): boolean {
  return action === 'retract_publish'
}

/** 评审流转按钮文案：retract → 撤回发布，其余保持原样。 */
export function reviewActionLabel(action: string, fallback: string): string {
  if (action === 'retract') return RETRACT_PUBLISH_LABEL
  return fallback
}

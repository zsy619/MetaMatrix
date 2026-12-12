/** 空间角色与分享角色的统一文案，避免两套词汇。 */
export const SPACE_ROLE_LABELS: Record<string, string> = {
  viewer: '浏览者（只读）',
  editor: '编辑者',
  admin: '管理员',
}

export const SHARE_ROLE_LABELS: Record<string, string> = {
  view: '只读',
  comment: '可评论',
  edit: '可编辑',
}

export function spaceRoleLabel(role: string): string {
  return SPACE_ROLE_LABELS[role] || role
}

export function shareRoleLabel(role: string): string {
  return SHARE_ROLE_LABELS[role] || role
}

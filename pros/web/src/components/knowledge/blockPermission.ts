/** 块级权限的最小规则（C2）。不是飞书级 ACL。浏览者 / 无 canWrite 不能改。 */

export const BLOCK_PERM_INHERIT = ''
export const BLOCK_PERM_EDIT = 'edit'
export const BLOCK_PERM_OWNER = 'owner'
export const BLOCK_PERM_READONLY = 'readonly'
export const BLOCK_PERM_HIDDEN = 'hidden'

export type BlockPermission =
  | typeof BLOCK_PERM_INHERIT
  | typeof BLOCK_PERM_EDIT
  | typeof BLOCK_PERM_OWNER
  | typeof BLOCK_PERM_READONLY
  | typeof BLOCK_PERM_HIDDEN

export const BLOCK_PERMISSION_OPTIONS: { value: BlockPermission; label: string; hint: string }[] = [
  { value: BLOCK_PERM_INHERIT, label: '跟随文档', hint: '有文档编辑权的人可以改这块' },
  { value: BLOCK_PERM_EDIT, label: '可编辑成员', hint: '与跟随文档相同，明确允许编辑者改' },
  { value: BLOCK_PERM_OWNER, label: '仅所有者与管理员', hint: '普通编辑者不能改这块' },
  { value: BLOCK_PERM_READONLY, label: '只读锁定', hint: '任何人不能改正文，需先改权限' },
  { value: BLOCK_PERM_HIDDEN, label: '对低权限隐藏', hint: '浏览者与普通编辑者看不到正文；仅所有者/管理员可见可改' },
]

export function normalizeBlockPermission(raw: string | null | undefined): BlockPermission {
  const v = (raw || '').trim().toLowerCase()
  if (!v || v === 'inherit' || v === 'default') return BLOCK_PERM_INHERIT
  if (v === 'edit' || v === 'editor' || v === 'write') return BLOCK_PERM_EDIT
  if (v === 'owner' || v === 'admin') return BLOCK_PERM_OWNER
  if (v === 'readonly' || v === 'read' || v === 'view') return BLOCK_PERM_READONLY
  if (v === 'hidden' || v === 'hide' || v === 'confidential') return BLOCK_PERM_HIDDEN
  return BLOCK_PERM_INHERIT
}

export function canSetBlockPermission(role: string, canWrite: boolean): boolean {
  if (!canWrite) return false
  const r = (role || '').trim().toLowerCase()
  return r === 'owner' || r === 'admin'
}

export function canEditBlockContent(permission: string, role: string, canWrite: boolean): boolean {
  if (!canWrite) return false
  const perm = normalizeBlockPermission(permission)
  const r = (role || '').trim().toLowerCase()
  switch (perm) {
    case BLOCK_PERM_INHERIT:
    case BLOCK_PERM_EDIT:
      return true
    case BLOCK_PERM_OWNER:
    case BLOCK_PERM_HIDDEN:
      return r === 'owner' || r === 'admin'
    case BLOCK_PERM_READONLY:
      return false
    default:
      return true
  }
}

/** 条 50：hidden 对非所有者/管理员不可见。 */
export function canViewBlockContent(permission: string, role: string): boolean {
  const perm = normalizeBlockPermission(permission)
  if (perm !== BLOCK_PERM_HIDDEN) return true
  const r = (role || '').trim().toLowerCase()
  return r === 'owner' || r === 'admin'
}

export function describeBlockPermission(permission: string): string {
  const perm = normalizeBlockPermission(permission)
  return BLOCK_PERMISSION_OPTIONS.find((o) => o.value === perm)?.label || '跟随文档'
}

/**
 * 通讯录筛选与权限钩子。
 *
 * @ 菜单只列出「当前文档可以提到」的人。权限由文档侧的 DirectoryPermission 描述，
 * 这里只做纯函数判断，方便单测，也方便后面换成后端下发的权限。
 */
import { matchesPinyin } from './rtePinyin'

export type DirectoryUser = {
  id: string
  name: string
  role?: string
  department?: string
  email?: string
  avatarUrl?: string
}

/** 文档对通讯录的可见范围。空约束表示不额外限制。 */
export type DirectoryPermission = {
  /** 明确允许提到的用户 id。为空表示不按 id 限制 */
  allowedUserIds?: readonly string[]
  /** 明确禁止提到的用户 id。优先级高于 allowedUserIds */
  deniedUserIds?: readonly string[]
  /** 只有这些部门的人可以被提到。为空表示不限制 */
  allowedDepartments?: readonly string[]
  /** 只有这些角色的人可以被提到。为空表示不限制 */
  allowedRoles?: readonly string[]
}

function listOf(value: readonly string[] | undefined): string[] {
  return Array.isArray(value) ? value.map((v) => String(v ?? '').trim()).filter(Boolean) : []
}

/** 这个人能不能在本篇文档里被 @。 */
export function canMentionUser(user: DirectoryUser, permission?: DirectoryPermission | null): boolean {
  if (!user || !user.id) return false
  const denied = listOf(permission?.deniedUserIds)
  if (denied.includes(user.id)) return false
  // allowedUserIds 显式存在（含空数组）时按白名单语义处理：
  // 空数组 = 谁都不能被 @（成员名单与面板名单无交集时用得上）。
  if (Array.isArray(permission?.allowedUserIds)) {
    const allowed = listOf(permission?.allowedUserIds)
    if (!allowed.includes(user.id)) return false
  }
  const departments = listOf(permission?.allowedDepartments)
  if (departments.length) {
    const dept = String(user.department ?? '').trim()
    if (!dept || !departments.includes(dept)) return false
  }
  const roles = listOf(permission?.allowedRoles)
  if (roles.length) {
    const role = String(user.role ?? '').trim()
    if (!role || !roles.includes(role)) return false
  }
  return true
}

/**
 * 合并「文档成员名单」这一层范围。
 *
 * 飞书的 @ 候选只来自文档成员 / 本次协作者。这里把成员名单当作一层白名单，
 * 与面板自身的允许名单取交集：
 * - 面板没设允许名单 → 用成员名单兜底；
 * - 面板设了允许名单 → 只保留同时属于成员名单的人；
 * - 两者交集为空 → 谁都不能被 @（allowedUserIds 为空数组）。
 *
 * 成员名单为空（未开启成员范围）时保持原行为，不额外限制。
 */
export function mergeMentionMemberScope(
  permission: DirectoryPermission | null | undefined,
  memberIds: readonly string[] | undefined,
): DirectoryPermission | null {
  const members = listOf(memberIds)
  if (!members.length) return permission ?? null
  const base = permission ?? null
  const allowed = listOf(base?.allowedUserIds)
  const scoped = allowed.length ? allowed.filter((id) => members.includes(id)) : members
  return {
    allowedUserIds: scoped,
    deniedUserIds: base?.deniedUserIds ? [...base.deniedUserIds] : undefined,
    allowedDepartments: base?.allowedDepartments ? [...base.allowedDepartments] : undefined,
    allowedRoles: base?.allowedRoles ? [...base.allowedRoles] : undefined,
  }
}

/** 按文档权限过滤通讯录。 */
export function filterDirectoryUsers(
  users: readonly DirectoryUser[],
  permission?: DirectoryPermission | null,
): DirectoryUser[] {
  return (users || []).filter((u) => canMentionUser(u, permission))
}

/**
 * 在通讯录里检索。先按权限过滤，再按关键词（支持拼音首字母），最后截断。
 * 空关键词返回全部可见的人。
 */
export function searchDirectoryUsers(
  users: readonly DirectoryUser[],
  query: string,
  permission?: DirectoryPermission | null,
  limit = 12,
): DirectoryUser[] {
  const permitted = filterDirectoryUsers(users, permission)
  const q = String(query ?? '').trim()
  const matched = !q
    ? permitted
    : permitted.filter((u) =>
        matchesPinyin(
          `${u.id} ${u.name} ${u.role || ''} ${u.department || ''} ${u.email || ''}`,
          q,
        ),
      )
  return matched.slice(0, Math.max(1, limit))
}

/** 面板 id -> 通讯录权限。键与画布面板 id 对齐。 */
export type MentionPermissionByPanelId = Record<string, DirectoryPermission>

/** 读某个面板的通讯录权限。缺省等于不限制。 */
export function readMentionPermission(
  map: MentionPermissionByPanelId | undefined,
  panelId: string | null | undefined,
): DirectoryPermission | null {
  if (!map || !panelId) return null
  const entry = map[panelId]
  if (!entry) return null
  return {
    allowedUserIds: entry.allowedUserIds ? [...entry.allowedUserIds] : undefined,
    deniedUserIds: entry.deniedUserIds ? [...entry.deniedUserIds] : undefined,
    allowedDepartments: entry.allowedDepartments ? [...entry.allowedDepartments] : undefined,
    allowedRoles: entry.allowedRoles ? [...entry.allowedRoles] : undefined,
  }
}

/** 写某个面板的通讯录权限。权限为空时删掉该面板的键。 */
export function writeMentionPermission(
  map: MentionPermissionByPanelId | undefined,
  panelId: string,
  permission: DirectoryPermission | null | undefined,
): MentionPermissionByPanelId | undefined {
  const next: MentionPermissionByPanelId = { ...(map || {}) }
  const id = panelId.trim()
  if (!id) return Object.keys(next).length ? next : undefined
  if (!permission) {
    delete next[id]
  } else {
    next[id] = {
      allowedUserIds: permission.allowedUserIds ? [...permission.allowedUserIds] : undefined,
      deniedUserIds: permission.deniedUserIds ? [...permission.deniedUserIds] : undefined,
      allowedDepartments: permission.allowedDepartments ? [...permission.allowedDepartments] : undefined,
      allowedRoles: permission.allowedRoles ? [...permission.allowedRoles] : undefined,
    }
  }
  return Object.keys(next).length ? next : undefined
}

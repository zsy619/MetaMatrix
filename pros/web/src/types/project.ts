/** 项目：画布的容器。一个项目下有多张画布。 */
export type Project = {
  id: string
  ownerUserId: string
  name: string
  /** 项目表情：列表里一眼认出项目。 */
  emoji: string
  /** 项目进度 0-100，由使用者维护。 */
  progress: number
  /** 列表里的手工顺序位，越小越靠前。 */
  sortOrder: number
  /** 是否固定在列表顶部。 */
  pinned: boolean
  createdAt: string
  updatedAt: string
}

/** 项目列表项，附带该项目的画布数量。 */
export type ProjectSummary = {
  id: string
  name: string
  emoji: string
  progress: number
  sortOrder: number
  pinned: boolean
  canvasCount: number
  createdAt: string
  updatedAt: string
}

/** 项目基本信息补丁：只更新传进来的字段。 */
export type ProjectPatch = {
  name?: string
  emoji?: string
  progress?: number
  /** 固定 / 取消固定。 */
  pinned?: boolean
}

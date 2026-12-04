/**
 * 知识库冷启动裁剪（清单 v2 #85）。
 *
 * 进入知识库只拉「概览 + 目录树 + 必要元数据」，
 * 图谱 / 成员 / 模板 / 质量体检 / 相似文档 / 事件流等一律等面板真的可见了再拉。
 *
 * 这里是纯决策层：给出「首屏必须加载什么」和「什么条件下才该加载」，
 * 组件层只负责把 IntersectionObserver 的结果喂进来。
 */

export type ColdStartResource =
  /** 概览汇总（KPI + 健康度 + 最近更新）。 */
  | 'summary'
  /** 目录树（由 KnowledgeTree 负责，不在本组件范围）。 */
  | 'tree'
  /** 最近打开。 */
  | 'recent'
  /** 最近活动流。 */
  | 'events'
  /** 质量体检。 */
  | 'quality'
  /** 疑似重复文档。 */
  | 'similar'
  /** 属性看板。 */
  | 'board'
  /** 业务标签词库。 */
  | 'dict'
  /** 知识图谱。 */
  | 'graph'
  /** 空间成员。 */
  | 'members'
  /** 模板。 */
  | 'templates'

/** 首屏必须加载：缺了就没法画出第一屏。 */
export const COLD_START_IMMEDIATE: readonly ColdStartResource[] = [
  'summary',
  'tree',
  'recent',
]

/** 可延后：面板真的可见 / 用户真的展开时才拉。 */
export const COLD_START_DEFERRED: readonly ColdStartResource[] = [
  'events',
  'quality',
  'similar',
  'board',
  'dict',
  'graph',
  'members',
  'templates',
]

export interface ColdStartState {
  /** 已经加载过的资源。 */
  loaded?: readonly ColdStartResource[]
  /** 已经进入视口（面板可见）的资源。 */
  visible?: readonly ColdStartResource[]
}

export interface ColdStartContext extends ColdStartState {
  /** 本次只关心这些资源；不传则按全量清单判断。 */
  scope?: readonly ColdStartResource[]
}

export interface ColdStartPlan {
  /** 现在就要发请求的资源。 */
  immediate: ColdStartResource[]
  /** 等可见 / 等用户触发再发的资源。 */
  deferred: ColdStartResource[]
}

const ALL_RESOURCES: readonly ColdStartResource[] = [
  ...COLD_START_IMMEDIATE,
  ...COLD_START_DEFERRED,
]

/**
 * 算出冷启动计划：哪些现在拉，哪些等一等。
 *
 * 规则：
 *   1. 首屏清单里的资源（summary / tree / recent）现在就要；
 *   2. 已经可见的面板（visible）现在就要，否则用户会看到空面板再突然填充；
 *   3. 其余一律延后；
 *   4. 已经 loaded 的资源不再重复请求。
 */
export function planColdStart(context: ColdStartContext = {}): ColdStartPlan {
  const loaded = new Set(context.loaded ?? [])
  const visible = new Set(context.visible ?? [])
  const scope = context.scope ? new Set(context.scope) : null
  const candidates = scope ? ALL_RESOURCES.filter((item) => scope.has(item)) : ALL_RESOURCES

  const immediate: ColdStartResource[] = []
  const deferred: ColdStartResource[] = []
  for (const resource of candidates) {
    if (loaded.has(resource)) continue
    if (COLD_START_IMMEDIATE.includes(resource) || visible.has(resource)) {
      immediate.push(resource)
    } else {
      deferred.push(resource)
    }
  }
  return { immediate, deferred }
}

/**
 * 某个资源此刻是否该发请求。
 *
 * 可见的资源随时可以拉（面板滚到视口里就该有内容），
 * 首屏资源无条件拉，其余一律等。
 */
export function shouldLoadNow(resource: ColdStartResource, state: ColdStartState = {}): boolean {
  const loaded = new Set(state.loaded ?? [])
  if (loaded.has(resource)) return false
  if (COLD_START_IMMEDIATE.includes(resource)) return true
  return new Set(state.visible ?? []).has(resource)
}

/** 资源名 → 中文标签，给「加载中」提示用。 */
export const COLD_START_LABELS: Record<ColdStartResource, string> = {
  summary: '概览',
  tree: '目录树',
  recent: '最近打开',
  events: '最近活动',
  quality: '质量体检',
  similar: '疑似重复',
  board: '属性看板',
  dict: '标签词库',
  graph: '知识图谱',
  members: '空间成员',
  templates: '模板',
}

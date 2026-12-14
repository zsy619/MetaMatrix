<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import TgDialog from '../components/ui/TgDialog.vue'
import { ElMessage } from 'element-plus'
import { aiBuilderPlan, aiBuilderEdit, type AiBuildPlan } from '../api/aiBuilder'
import { applyAiBuildPlan, type AiBuildApplyResult } from '../api/aiBuilderApply'
import { listProjects } from '../api/projects'
import { listKnowledgeSpaces, type KnowledgeSpace } from '../api/knowledge'
import { useAuthStore } from '../stores/auth'
import {
  deriveSessionTitle,
  loadAiBuildSessions,
  newAiBuildSessionId,
  removeAiBuildSession,
  saveAiBuildSessions,
  upsertAiBuildSession,
  type AiBuildSession,
} from '../utils/aiBuilderSessions'
import type { ProjectSummary } from '../types/project'

/* ---------------- 布局三形态 ---------------- */
type LayoutMode = 'chat' | 'split' | 'canvas-full'
const layoutMode = ref<LayoutMode>('split')
const splitRatio = ref(42)
const showSessions = ref(false)

const dragState = reactive({ dragging: false })
const shellRef = ref<HTMLElement | null>(null)
const OVER_COLLAPSE = 4 // 拖过头阈值（%）

function onDividerDown() {
  dragState.dragging = true
  const shell = shellRef.value
  if (!shell) return
  const rect = shell.getBoundingClientRect()
  const move = (ev: MouseEvent) => {
    const pct = ((ev.clientX - rect.left) / rect.width) * 100
    splitRatio.value = Math.min(80, Math.max(0, pct))
    bumpRelTick()
    if (pct < OVER_COLLAPSE - 2) shell.classList.add('over-left')
    else if (pct > 96) shell.classList.add('over-right')
    else shell.classList.remove('over-left', 'over-right')
  }
  const up = (ev: MouseEvent) => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
    dragState.dragging = false
    shell.classList.remove('over-left', 'over-right')
    const pct = ((ev.clientX - rect.left) / rect.width) * 100
    if (pct < OVER_COLLAPSE) { layoutMode.value = 'canvas-full'; splitRatio.value = 42 }
    else if (pct > 96) layoutMode.value = 'chat'
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
}

function exitCanvasFull() { layoutMode.value = 'split' }
function onEsc(e: KeyboardEvent) {
  if (e.key === 'Escape' && layoutMode.value === 'canvas-full') exitCanvasFull()
}
onMounted(() => {
  window.addEventListener('keydown', onEsc)
  sessions.value = loadAiBuildSessions(userKey.value)
  void loadTargets()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onEsc)
  syncCurrentSession()
})

const auth = useAuthStore()
/** 会话按账号分桶：同一台机器上不同账号互不串数据。 */
const userKey = computed(() => auth.currentUserId || 'anon')

/* ---------------- 会话存档（真实数据，不是演示列表） ---------------- */
const sessions = ref<AiBuildSession[]>([])
const currentSessionId = ref('')

function persistSessions() {
  saveAiBuildSessions(userKey.value, sessions.value)
}

function currentSession(): AiBuildSession | null {
  return sessions.value.find((s) => s.id === currentSessionId.value) ?? null
}

/** 把当前画布状态写回当前会话（自动存档）。 */
function syncCurrentSession() {
  const session = currentSession()
  if (!session) return
  const next: AiBuildSession = {
    ...session,
    tables: tables.map((t) => ({ ...t })),
    thought: [...thinkingLines.value],
    changes: changes.map((c) => ({ ...c })),
    nodes: nodes.map((n) => ({ ...n })),
    relations: relations.map((r) => ({ ...r })),
    updatedAt: Date.now(),
  }
  sessions.value = upsertAiBuildSession(sessions.value, next)
  persistSessions()
}

function selectSession(session: AiBuildSession) {
  syncCurrentSession()
  currentSessionId.value = session.id
  userPrompt.value = session.prompt
  thinkingLines.value = [...session.thought]
  tables.splice(0, tables.length, ...session.tables.map((t) => ({ ...t })))
  changes.splice(0, changes.length, ...session.changes.map((c) => ({ ...c })))
  nodes.splice(0, nodes.length, ...session.nodes.map((n) => ({ ...n })))
  relations.splice(0, relations.length, ...(session.relations ?? []).map((r) => ({ ...r })))
  streamingText.value = session.plan
  phase.value = session.tables.length ? 'done' : 'idle'
  orbVisible.value = false
  layoutMode.value = 'split'
}

function deleteSession(session: AiBuildSession) {
  sessions.value = removeAiBuildSession(sessions.value, session.id)
  persistSessions()
  if (currentSessionId.value === session.id) {
    currentSessionId.value = ''
    reset()
  }
}

function newSession() {
  syncCurrentSession()
  currentSessionId.value = ''
  reset()
  layoutMode.value = 'split'
}

/* ---------------- 构建阶段状态机 ---------------- */
type Phase = 'idle' | 'thinking' | 'drafting' | 'drawing' | 'relating' | 'pages' | 'approval' | 'done'
const phase = ref<Phase>('idle')
const chatInput = ref('')
const streamingText = ref('')
const thinkingLines = ref<string[]>([])

const suggestions = [
  { icon: '📋', title: '合同审计系统', desc: '合同台账 + 审批流程 + 审计留痕' },
  { icon: '🧾', title: '报销管理', desc: '报销单 + 多级审批 + 月度汇总' },
  { icon: '👥', title: '客户跟进', desc: '客户档案 + 跟进记录 + 看板' },
]

interface TableItem {
  name: string
  fields: string[]
  /** 字段名 → 中文类型标签（手改或 AI 改过的字段会写进来）。 */
  fieldTypes?: Record<string, string>
  status: 'pending' | 'drawing' | 'done'
}
const tables = reactive<TableItem[]>([])
interface Cursor { id: string; kind: 'main' | 'sub'; x: number; y: number }
const cursors = reactive<Cursor[]>([])
/* J: 光球——从对话区方向飞入画布，落到主光标落点。 */
const orbVisible = ref(false)
const orbStyle = ref<Record<string, string>>({})
function flyOrbTo(x: number, y: number, onLand: () => void) {
  orbStyle.value = { left: '-34%', top: '58%', transition: 'none' }
  orbVisible.value = true
  // 双 rAF：先渲染初始位置一帧，再开启 transition 飞向目标，避免起始帧被合并。
  requestAnimationFrame(() => requestAnimationFrame(() => {
    orbStyle.value = { left: x + '%', top: y + '%', transition: 'left .65s cubic-bezier(.2,.8,.3,1), top .65s cubic-bezier(.2,.8,.3,1)' }
  }))
  later(() => { orbVisible.value = false; onLand() }, 700)
}

let timers: number[] = []
function clearTimers() { timers.forEach((t) => clearTimeout(t)); timers = [] }
function later(fn: () => void, ms: number) { timers.push(window.setTimeout(fn, ms)) }

const THINK_STEPS = [
  '理解需求：提取实体与业务流程…',
  '识别核心对象：合同、审批记录、审计日志',
  '设计表结构与字段类型…',
  '规划页面：列表页 / 表单页 / 审批视图',
]

function startBuild(prompt: string) {
  if (!prompt.trim() || phase.value !== 'idle') return
  userPrompt.value = prompt
  phase.value = 'thinking'
  thinkingLines.value = []
  // 每次开建就是一个新会话：先落一条空会话，规划回来后再补内容。
  currentSessionId.value = newAiBuildSessionId()
  const now = Date.now()
  sessions.value = upsertAiBuildSession(sessions.value, {
    id: currentSessionId.value,
    title: deriveSessionTitle(prompt),
    prompt,
    plan: '',
    tables: [],
    thought: [],
    changes: [],
    nodes: [],
    relations: [],
    createdAt: now,
    updatedAt: now,
  })
  persistSessions()
  // 03: 调后端规划接口；失败时降级回内置演示脚本。
  aiBuilderPlan(prompt)
    .then((plan) => applyPlan(plan))
    .catch(() => applyPlan(fallbackPlan(prompt)))
}

const userPrompt = ref('')
/** 当前规划来源：ai = 外部模型，local = 本地降级模板。 */
const planMode = ref<'ai' | 'local'>('local')

// 降级规划：后端不可用时用，保持演示流程完整。
function fallbackPlan(prompt: string): AiBuildPlan {
  return {
    mode: 'local',
    plan: '我为你设计了「' + prompt + '」：\n\n核心表：contracts（合同台账）、approvals（审批记录）、audit_logs（审计日志）\n\n接下来我会在画布上把它们建出来，并连通审批关系。',
    tables: [
      { name: 'contracts 合同台账', fields: ['合同编号', '合同名称', '签订日期', '金额', '状态'] },
      { name: 'approvals 审批记录', fields: ['单据', '审批人', '审批结果', '审批日期'] },
      { name: 'audit_logs 审计日志', fields: ['操作人', '操作类型', '操作时间', '详情'] },
    ],
    thought: [...THINK_STEPS],
  }
}

function applyPlan(plan: AiBuildPlan) {
  planMode.value = plan.mode === 'ai' ? 'ai' : 'local'
  // 03: 思考过程逐行流出。
  const lines = plan.thought.length ? plan.thought : [...THINK_STEPS]
  lines.forEach((line, i) => later(() => thinkingLines.value.push(line), 350 * (i + 1)))
  later(() => { phase.value = 'drafting' }, 350 * (lines.length + 1))
  const planText = plan.plan
  let i = 0
  const typeTimer = window.setInterval(() => {
    streamingText.value = planText.slice(0, ++i)
    if (i >= planText.length) {
      clearInterval(typeTimer)
      tables.splice(0, tables.length, ...plan.tables.slice(0, 3).map((t) => ({
        name: t.name,
        fields: [...t.fields],
        status: 'pending' as const,
      })))
      later(() => {
        phase.value = 'drawing'
        // J: 光球从对话区方向飞入画布，落地后主光标才出现。
        flyOrbTo(30, 40, () => {
          cursors.push({ id: 'main', kind: 'main', x: 30, y: 40 })
          drawSequentially()
        })
      }, 900)
    }
  }, 24)
  timers.push(typeTimer as unknown as number)
}

function drawSequentially() {
  // D: 光标位置跟随表节点真实布局（模板里 left: 6+idx*24%, top: 14+(idx%2)*32%）。
  const total = Math.min(tables.length, 3)
  for (let idx = 0; idx < total; idx++) {
    const idx2 = idx
    later(() => {
      const t = tables[idx2]
      if (t) t.status = 'drawing'
      const tx = 6 + idx2 * 24 + 8
      const ty = 14 + (idx2 % 2) * 32 + 8
      const main = cursors.find((c) => c.id === 'main')
      if (main) { main.x = tx; main.y = ty }
      // 并行小光标贴在当前表内部偏右下，跟随真实表位置。
      if (idx2 > 0) cursors.push({ id: `sub-${idx2}`, kind: 'sub', x: tx + 6, y: ty + 16 })
    }, 1400 * idx2)
    later(() => {
      const t = tables[idx2]
      if (t) t.status = 'done'
      // 该表画完后回收对应小光标。
      const si = cursors.findIndex((c) => c.id === `sub-${idx2}`)
      if (si >= 0) cursors.splice(si, 1)
    }, 1400 * (idx2 + 1) - 200)
  }
  later(() => { phase.value = 'relating'; ensureDefaultRelations() }, 1400 * total + 300)
  later(() => { phase.value = 'pages' }, 1400 * total + 1600)
  later(() => { phase.value = 'approval' }, 1400 * total + 2600)
  later(() => { phase.value = 'done' }, 1400 * total + 3400)
}

function reset() {
  clearTimers()
  phase.value = 'idle'
  streamingText.value = ''
  thinkingLines.value = []
  tables.splice(0, tables.length)
  cursors.splice(0, cursors.length)
  orbVisible.value = false
  changes.splice(0, changes.length)
  relations.splice(0, relations.length)
  selectedRelation.value = ''
  pagePreview.value = null
}

/* ---------------- 变更追踪（12~16） ---------------- */
interface Change { id: number; target: string; field: string; by: 'me' | 'AI' }
const changes = reactive<Change[]>([])
let changeId = 0
function addChange(target: string, field: string, by: 'me' | 'AI') {
  changes.push({ id: ++changeId, target, field, by })
}
function changeOf(t: string, f: string) { return changes.find((c) => c.target === t && c.field === f) }

/** 按作者统计改动数，给「谁改的」用。 */
const changeStats = computed(() => {
  const mine = changes.filter((c) => c.by === 'me').length
  const ai = changes.filter((c) => c.by === 'AI').length
  return { mine, ai, total: changes.length }
})

/* 属性面板 */
const selectedTable = ref<TableItem | null>(null)
const selectedNode = ref<{ id: string; lane: number; name: string } | null>(null)
const inspectorOpen = ref(false)
function openTable(t: TableItem) { selectedTable.value = t; selectedNode.value = null; inspectorOpen.value = true }

const newField = reactive({ name: '', type: '文本' })
const FIELD_TYPES = ['文本', '数字', '日期', '选项', '人员']
function addField() {
  const t = selectedTable.value
  if (!t || !newField.name.trim() || t.fields.includes(newField.name)) return
  if (newField.name.includes('日期')) newField.type = '日期'
  t.fields.push(newField.name)
  t.fieldTypes = t.fieldTypes || {}
  t.fieldTypes[newField.name] = newField.type
  addChange(t.name, newField.name, 'me')
  newField.name = ''; newField.type = '文本'
}
function removeField(t: TableItem, field: string) {
  const i = t.fields.indexOf(field)
  if (i < 0) return
  t.fields.splice(i, 1)
  if (t.fieldTypes) delete t.fieldTypes[field]
  addChange(t.name, field, 'me')
}
function aiEditTable() {
  const t = selectedTable.value
  if (!t) return
  const f = `备注${t.fields.length + 1}`
  t.fields.push(f)
  addChange(t.name, f, 'AI')
}

/* ---------------- B/C: 对话任意阶段可用，AI 改画布 ---------------- */
/** 对话消息（含 AI 改动的回执）。 */
interface ChatTurn { role: 'user' | 'ai'; text: string }
const chatTurns = reactive<ChatTurn[]>([])
const editing = ref(false)
const aiEditSummary = ref('')

/** 发一句话：idle 时是「开始构建」，其它阶段是「让 AI 改表结构」。 */
function sendChat() {
  const text = chatInput.value.trim()
  if (!text) return
  chatInput.value = ''
  if (phase.value === 'idle') {
    startBuild(text)
    return
  }
  chatTurns.push({ role: 'user', text })
  void runAiEdit(text)
}

/** 把指令交给后端，拿到结构化操作后在画布上落地并标绿记「AI」。 */
async function runAiEdit(instruction: string) {
  editing.value = true
  aiEditSummary.value = ''
  const scope = selectedTable.value ?? tables[0]
  const scopeTables = scope ? tables.map((t) => t.name) : []
  const scopeFields = scope ? scope.fields : []
  try {
    const res = await aiBuilderEdit({
      prompt: instruction,
      tables: scopeTables,
      fields: scopeFields,
    })
    const target = selectedTable.value ?? tables[0]
    if (!target) {
      chatTurns.push({ role: 'ai', text: '画布上还没有表，先说个需求我来搭。' })
      return
    }
    let applied = 0
    for (const op of res.ops) {
      // 模型常只给英文标识（contracts），我们的表名是「contracts 合同台账」，按前缀兜住。
      const tbl =
        tables.find((t) => t.name === op.table) ??
        tables.find((t) => t.name.startsWith(op.table) || t.name.split(' ')[0] === op.table) ??
        target
      if (op.op === 'add') {
        if (!tbl.fields.includes(op.field)) {
          tbl.fields.push(op.field)
          tbl.fieldTypes = tbl.fieldTypes || {}
          tbl.fieldTypes[op.field] = baseTypeToLabel(op.type || 'text')
          addChange(tbl.name, op.field, 'AI')
          applied++
        }
      } else if (op.op === 'remove') {
        const i = tbl.fields.indexOf(op.field)
        if (i >= 0) {
          tbl.fields.splice(i, 1)
          if (tbl.fieldTypes) delete tbl.fieldTypes[op.field]
          addChange(tbl.name, op.field, 'AI')
          applied++
        }
      } else if (op.op === 'rename' && op.newName) {
        const i = tbl.fields.indexOf(op.field)
        if (i >= 0 && !tbl.fields.includes(op.newName)) {
          tbl.fields[i] = op.newName
          const oldType = tbl.fieldTypes?.[op.field]
          if (oldType) {
            tbl.fieldTypes = { ...tbl.fieldTypes, [op.newName]: oldType }
            delete tbl.fieldTypes[op.field]
          }
          addChange(tbl.name, op.newName, 'AI')
          applied++
        }
      }
    }
    aiEditSummary.value = res.summary
    chatTurns.push({
      role: 'ai',
      text: applied ? `${res.summary}（已改动 ${applied} 处，标绿记作 AI）` : '这次没有需要改的地方。',
    })
  } catch (err) {
    chatTurns.push({ role: 'ai', text: `改不动：${(err as Error)?.message || '接口出错'}` })
  } finally {
    editing.value = false
  }
}

/** 字段类型的中文标签（与 utils/aiBuilderBuild 的推断规则一致）。 */
function inferLabel(field: string): string {
  if (field.includes('日期') || field.includes('时间')) return '日期'
  if (field.includes('金额') || field.includes('数量')) return '数字'
  if (field.includes('状态') || field.includes('结果')) return '选项'
  if (field.includes('人员') || field.includes('审批人')) return '人员'
  return '文本'
}

/** Base 类型 → 界面中文标签。 */
function baseTypeToLabel(t: string): string {
  const map: Record<string, string> = {
    text: '文本', long_text: '文本', number: '数字', date: '日期',
    single_select: '选项', user: '人员',
  }
  return map[t] || '文本'
}

/* ---------------- 07: 表关系连线（真实坐标、可增删） ---------------- */
interface TableRelation { from: string; to: string }
const relations = reactive<TableRelation[]>([])
/** 关系线坐标靠 DOM 测量，位置变化后手动 bump 触发重算。 */
const relTick = ref(0)
function bumpRelTick() { relTick.value++ }
const canvasBodyRef = ref<HTMLElement | null>(null)

function tableEl(name: string): HTMLElement | null {
  const host = canvasBodyRef.value
  if (!host) return null
  return host.querySelector<HTMLElement>(`[data-table-name="${CSS.escape(name)}"]`)
}
/** 表节点中心点（画布局部坐标，与 .ab-relations SVG 同一坐标系）。 */
function tableCenter(name: string): { x: number; y: number } | null {
  const el = tableEl(name)
  const host = canvasBodyRef.value
  if (!el || !host) return null
  const r = el.getBoundingClientRect()
  const h = host.getBoundingClientRect()
  return { x: r.left + r.width / 2 - h.left, y: r.top + r.height / 2 - h.top }
}

function relationKey(r: TableRelation) { return `${r.from}→${r.to}` }
const selectedRelation = ref('')
function onRelationClick(key: string) {
  selectedRelation.value = selectedRelation.value === key ? '' : key
}
function removeRelation(key: string) {
  const i = relations.findIndex((r) => relationKey(r) === key)
  if (i >= 0) relations.splice(i, 1)
  if (selectedRelation.value === key) selectedRelation.value = ''
}

/** drawing 结束后按顺序补默认关系（0→1→2），已有不重复。 */
function ensureDefaultRelations() {
  for (let i = 0; i + 1 < Math.min(tables.length, 3); i++) {
    const from = tables[i].name
    const to = tables[i + 1].name
    if (!relations.some((r) => r.from === from && r.to === to)) relations.push({ from, to })
  }
}

const relationPaths = computed(() => {
  void relTick.value
  return relations
    .map((r) => {
      const p1 = tableCenter(r.from)
      const p2 = tableCenter(r.to)
      if (!p1 || !p2) return null
      return { key: relationKey(r), d: curve(p1, p2), mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 } }
    })
    .filter((r): r is { key: string; d: string; mid: { x: number; y: number } } => !!r)
})

/* 表节点连线：从「+」拖到另一张表。 */
const tableLinking = reactive({ active: false, from: '', x: 0, y: 0, hover: '' })
function startTableLink(name: string, e: MouseEvent) {
  e.stopPropagation()
  e.preventDefault()
  tableLinking.active = true
  tableLinking.from = name
  const host = canvasBodyRef.value
  if (host) {
    const h = host.getBoundingClientRect()
    tableLinking.x = e.clientX - h.left
    tableLinking.y = e.clientY - h.top
  }
  window.addEventListener('mousemove', onTableLinkMove)
  window.addEventListener('mouseup', onTableLinkEnd)
}
function onTableLinkMove(e: MouseEvent) {
  const host = canvasBodyRef.value
  if (host) {
    const h = host.getBoundingClientRect()
    tableLinking.x = e.clientX - h.left
    tableLinking.y = e.clientY - h.top
  }
  const el = document.elementFromPoint(e.clientX, e.clientY)
  const hit = el?.closest?.('[data-table-name]') as HTMLElement | null
  tableLinking.hover = hit?.dataset.tableName ?? ''
}
function onTableLinkEnd(e: MouseEvent) {
  window.removeEventListener('mousemove', onTableLinkMove)
  window.removeEventListener('mouseup', onTableLinkEnd)
  const el = document.elementFromPoint(e.clientX, e.clientY)
  const hit = el?.closest?.('[data-table-name]') as HTMLElement | null
  const to = hit?.dataset.tableName ?? ''
  if (tableLinking.from && to && to !== tableLinking.from &&
      !relations.some((r) => r.from === tableLinking.from && r.to === to)) {
    relations.push({ from: tableLinking.from, to })
  }
  tableLinking.active = false
  tableLinking.from = ''
  tableLinking.hover = ''
}
const tableLinkPreview = computed(() => {
  void relTick.value
  if (!tableLinking.active || !tableLinking.from) return ''
  const p1 = tableCenter(tableLinking.from)
  if (!p1) return ''
  return curve(p1, { x: tableLinking.x, y: tableLinking.y })
})

/* 位置变化（阶段推进 / 布局切换）时重算关系线坐标。 */
watch(phase, (p) => {
  if (['relating', 'pages', 'approval', 'done'].includes(p)) void nextTick(() => bumpRelTick())
})
watch(layoutMode, () => void nextTick(() => bumpRelTick()))

/* ---------------- 08: 页面预览（基于真实表结构） ---------------- */
/** 表显示名：「contracts 合同台账」→「合同台账」。 */
function tableLabel(name: string): string {
  const m = name.match(/^\s*[A-Za-z_][A-Za-z0-9_]*\s+(.+)$/)
  return m ? m[1] : name
}
const primaryTable = computed(() => tables.find((t) => t.status === 'done') ?? tables[0])
/** 由主表推导两个页面：列表页 + 表单页。 */
const pageCards = computed(() => {
  const t = primaryTable.value
  if (!t) return []
  const label = tableLabel(t.name)
  return [
    { kind: 'list' as const, icon: '📄', title: `${label}列表页` },
    { kind: 'form' as const, icon: '📝', title: `${label}表单页` },
  ]
})
const pagePreview = ref<null | { kind: 'list' | 'form'; title: string }>(null)
const pagePreviewOpen = computed({
  get: () => pagePreview.value !== null,
  set: (v: boolean) => { if (!v) pagePreview.value = null },
})
function openPagePreview(kind: 'list' | 'form') {
  const card = pageCards.value.find((c) => c.kind === kind)
  if (card) pagePreview.value = { kind, title: card.title }
}
/** 列表页假数据条宽度：按字段名长度给个稳定的随机感。 */
function cellWidth(field: string): string {
  return Math.min(90, Math.max(30, field.length * 7 + 24)) + 'px'
}
/** 表单页字段对应的控件示意文案。 */
function controlHint(field: string): string {
  const ty = primaryTable.value?.fieldTypes?.[field] || inferLabel(field)
  if (ty === '日期') return 'yyyy/mm/dd'
  if (ty === '数字') return '请输入数字'
  if (ty === '选项') return '请选择 ▾'
  if (ty === '人员') return '@ 搜索成员'
  return '请输入'
}

/* 审批泳道 */
const lanes = ['发起', '审批', '完成'] as const
interface FlowNode { id: string; lane: number; name: string }
const nodes = reactive<FlowNode[]>([
  { id: 'n1', lane: 0, name: '提交合同' }, { id: 'n2', lane: 0, name: '上传附件' },
  { id: 'n3', lane: 1, name: '法务审批' }, { id: 'n4', lane: 1, name: '财务审批' },
  { id: 'n5', lane: 2, name: '归档' },
])
function openNode(n: FlowNode) { selectedNode.value = n; selectedTable.value = null; inspectorOpen.value = true }

/* 09: 拖节点边上的「+」连线 */
interface FlowEdge { from: string; to: string }
const edges = reactive<FlowEdge[]>([
  { from: 'n1', to: 'n3' }, { from: 'n1', to: 'n4' }, { from: 'n2', to: 'n3' }, { from: 'n3', to: 'n5' }, { from: 'n4', to: 'n5' },
])
const linking = reactive({ active: false, from: '', x: 0, y: 0, hoverId: '' })
const laneRef = ref<HTMLElement | null>(null)

/* 连线删除：点线选中后按 Delete，或点线上的「×」 */
const selectedEdge = ref('')
/** 选中关系线的中点（放删除按钮）。 */
function relationMid(key: string): { x: number; y: number } | null {
  return relationPaths.value.find((r) => r.key === key)?.mid ?? null
}
/** G: 审批流程明细弹窗。 */
const flowOpen = ref(false)
function edgeLabel(e: FlowEdge): string {
  const from = nodes.find((n) => n.id === e.from)?.name ?? e.from
  const to = nodes.find((n) => n.id === e.to)?.name ?? e.to
  return `${from} → ${to}`
}

function edgeKey(e: FlowEdge) { return `${e.from}-${e.to}` }
function removeEdge(key: string) {
  const i = edges.findIndex((x) => edgeKey(x) === key)
  if (i >= 0) edges.splice(i, 1)
  if (selectedEdge.value === key) selectedEdge.value = ''
}
function onEdgeClick(e: FlowEdge, ev: MouseEvent) {
  ev.stopPropagation()
  const key = edgeKey(e)
  selectedEdge.value = selectedEdge.value === key ? '' : key
}
function onEdgeKeydown(e: KeyboardEvent) {
  // K: % 键切换会话列表；输入框/富文本内不触发。
  const el = e.target as HTMLElement | null
  const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
  if (e.key === '%' && !typing) {
    e.preventDefault()
    showSessions.value = !showSessions.value
    return
  }
  if (e.key !== 'Delete' && e.key !== 'Backspace') return
  if (selectedEdge.value) {
    e.preventDefault()
    removeEdge(selectedEdge.value)
  } else if (selectedRelation.value) {
    e.preventDefault()
    removeRelation(selectedRelation.value)
  }
}
onMounted(() => {
  window.addEventListener('keydown', onEdgeKeydown)
  window.addEventListener('resize', bumpRelTick)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onEdgeKeydown)
  window.removeEventListener('resize', bumpRelTick)
})

/* 节点跨泳道拖动 */
const dragging = reactive({ active: false, id: '', x: 0, y: 0, overLane: -1 })
function startDragNode(nodeId: string, e: MouseEvent) {
  // 只在按住节点主体时开始拖动，「+」手柄自己会阻止冒泡。
  e.stopPropagation()
  dragging.active = true
  dragging.id = nodeId
  dragging.x = e.clientX
  dragging.y = e.clientY
  window.addEventListener('mousemove', onDragNodeMove)
  window.addEventListener('mouseup', onDragNodeEnd)
}
function laneIndexAt(clientX: number, clientY: number): number {
  const host = laneRef.value
  if (!host) return -1
  const lanes = host.querySelectorAll<HTMLElement>('[data-lane-index]')
  for (let i = 0; i < lanes.length; i++) {
    const r = lanes[i].getBoundingClientRect()
    if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) return i
  }
  return -1
}
function onDragNodeMove(e: MouseEvent) {
  dragging.x = e.clientX
  dragging.y = e.clientY
  dragging.overLane = laneIndexAt(e.clientX, e.clientY)
}
function onDragNodeEnd() {
  window.removeEventListener('mousemove', onDragNodeMove)
  window.removeEventListener('mouseup', onDragNodeEnd)
  const node = nodes.find((n) => n.id === dragging.id)
  if (node && dragging.overLane >= 0) node.lane = dragging.overLane
  dragging.active = false
  dragging.id = ''
  dragging.overLane = -1
}

function nodeEl(id: string): HTMLElement | null {
  if (!laneRef.value) return null
  return laneRef.value.querySelector<HTMLElement>(`[data-node-id="${id}"]`)
}
function nodeCenter(id: string): { x: number; y: number } | null {
  const el = nodeEl(id)
  const host = laneRef.value
  if (!el || !host) return null
  const r = el.getBoundingClientRect()
  const h = host.getBoundingClientRect()
  // 换算到 SVG 容器内的局部坐标。
  return { x: r.left + r.width / 2 - h.left, y: r.top + r.height / 2 - h.top }
}
function startLink(nodeId: string, e: MouseEvent) {
  e.stopPropagation()
  e.preventDefault()
  linking.active = true
  linking.from = nodeId
  linking.x = e.clientX
  linking.y = e.clientY
  updateLinkPos(e)
  window.addEventListener('mousemove', onLinkMove)
  window.addEventListener('mouseup', onLinkEnd)
}
function updateLinkPos(e: MouseEvent) {
  const host = laneRef.value
  if (!host) return
  const h = host.getBoundingClientRect()
  linking.x = e.clientX - h.left
  linking.y = e.clientY - h.top
}
function onLinkMove(e: MouseEvent) {
  updateLinkPos(e)
  const el = document.elementFromPoint(e.clientX, e.clientY)
  const hit = el?.closest?.('[data-node-id]') as HTMLElement | null
  linking.hoverId = hit?.dataset.nodeId ?? ''
}
function onLinkEnd(e: MouseEvent) {
  window.removeEventListener('mousemove', onLinkMove)
  window.removeEventListener('mouseup', onLinkEnd)
  const el = document.elementFromPoint(e.clientX, e.clientY)
  const hit = el?.closest?.('[data-node-id]') as HTMLElement | null
  const to = hit?.dataset.nodeId ?? ''
  if (linking.from && to && to !== linking.from && !edges.some((x) => x.from === linking.from && x.to === to)) {
    edges.push({ from: linking.from, to })
  }
  linking.active = false
  linking.from = ''
  linking.hoverId = ''
}
function curve(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const mx = (a.x + b.x) / 2
  return `M ${a.x} ${a.y} C ${mx} ${a.y}, ${mx} ${b.y}, ${b.x} ${b.y}`
}
const edgePaths = computed(() =>
  edges
    .map((e) => {
      const p1 = nodeCenter(e.from)
      const p2 = nodeCenter(e.to)
      if (!p1 || !p2) return null
      const key = edgeKey(e)
      // 线中点：用于放删除按钮与命中区域。
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }
      return { key, from: e.from, to: e.to, d: curve(p1, p2), mid }
    })
    .filter((e): e is { key: string; from: string; to: string; d: string; mid: { x: number; y: number } } => !!e),
)
const linkPreview = computed(() => {
  if (!linking.active || !linking.from) return ''
  const p1 = nodeCenter(linking.from)
  if (!p1) return ''
  return curve(p1, { x: linking.x, y: linking.y })
})

const buildDialog = ref(false)
/** 改动明细弹窗 */
const changesOpen = ref(false)
/** 构建确认弹窗里的目标位置。 */
const projects = ref<ProjectSummary[]>([])
const spaces = ref<KnowledgeSpace[]>([])
const targetProjectId = ref('')
const targetSpaceId = ref('')
const applying = ref(false)
/** 构建产物：表名 → 目录树节点 id，供「打开」用。 */
const appliedResult = ref<AiBuildApplyResult | null>(null)

async function loadTargets() {
  try {
    const list = await listProjects()
    projects.value = list
    if (!targetProjectId.value && list.length) targetProjectId.value = list[0].id
  } catch {
    projects.value = []
  }
  await loadSpaces()
}

async function loadSpaces() {
  if (!targetProjectId.value) {
    spaces.value = []
    return
  }
  try {
    spaces.value = await listKnowledgeSpaces(targetProjectId.value)
  } catch {
    spaces.value = []
  }
}

watch(targetProjectId, () => {
  targetSpaceId.value = ''
  void loadSpaces()
})

/** 真正把规划落进知识库：建 sheet 节点 → 建 Base 表 → 建字段。 */
async function doBuild() {
  const projectId = targetProjectId.value
  if (!projectId) {
    ElMessage.warning('先选一个项目')
    return
  }
  applying.value = true
  try {
    const result = await applyAiBuildPlan(
      // I: 把手改 / AI 改过的字段类型一并带上，构建时一起生效。
      tables.map((t) => ({
        name: t.name,
        fields: [...t.fields],
        fieldTypes: t.fieldTypes ? { ...t.fieldTypes } : undefined,
      })),
      { projectId, spaceId: targetSpaceId.value || null },
    )
    appliedResult.value = result
    if (result.tables.length) {
      ElMessage.success(`已建 ${result.tables.length} 张表`)
    }
    if (result.errors.length) {
      ElMessage.warning(`${result.errors.length} 张表未建成：${result.errors[0]}`)
    }
    if (!result.tables.length) {
      ElMessage.error('没有表建成')
      return
    }
    buildDialog.value = false
  } catch (err) {
    ElMessage.error((err as Error)?.message || '构建失败')
  } finally {
    applying.value = false
  }
}

function confirmBuild() { void doBuild() }

const progressPct = computed(() => {
  const m: Record<Phase, number> = { idle: 0, thinking: 8, drafting: 20, drawing: 45, relating: 60, pages: 75, approval: 88, done: 100 }
  return m[phase.value]
})
const phaseLabel = computed(() => {
  const m: Record<Phase, string> = { idle: '待开始', thinking: '思考中', drafting: '撰写方案', drawing: '绘制表结构', relating: '连接关系', pages: '搭建页面', approval: '设计审批流', done: '构建完成' }
  return m[phase.value]
})
const canvasVisible = computed(() => layoutMode.value !== 'chat')
</script>

<template>
  <div class="ab-shell" ref="shellRef" :class="{ dragging: dragState.dragging }">
    <!-- 22: 会话列表 -->
    <aside v-show="showSessions" class="ab-sessions">
      <div class="ab-sessions-title">会话</div>
      <button type="button" class="ab-btn-ghost ab-sessions-new" @click="newSession">＋ 新会话</button>
      <p v-if="!sessions.length" class="ab-sessions-empty">还没有会话，描述一个需求开始。</p>
      <div
        v-for="s in sessions"
        :key="s.id"
        class="ab-session-row"
        :class="{ 'is-active': s.id === currentSessionId }"
      >
        <button type="button" class="ab-session-item" @click="selectSession(s)">
          <span class="dot" />
          <span class="ab-session-title">{{ s.title }}</span>
        </button>
        <button
          type="button"
          class="ab-session-del"
          title="删除会话"
          aria-label="删除会话"
          @click.stop="deleteSession(s)"
        >×</button>
      </div>
    </aside>

    <!-- 对话栏 -->
    <section
      class="ab-chat"
      :class="{ 'is-fullscreen-bar': layoutMode === 'canvas-full' }"
      :style="layoutMode === 'split' ? { width: splitRatio + '%' } : undefined"
    >
      <header class="ab-chat-head">
        <button class="ab-icon-btn" title="会话列表（按 % 切换）" @click="showSessions = !showSessions">☰</button>
        <strong>AI 构建模式</strong>
        <span class="ab-phase-chip">{{ phaseLabel }}</span>
        <span class="ab-mode-chip" :class="'mode-' + planMode" :title="planMode === 'ai' ? '由外部大模型生成规划' : '未配置外部模型，使用本地模板规划'">
          {{ planMode === 'ai' ? 'AI 模型' : '本地模板' }}
        </span>
        <button v-if="phase === 'done'" class="ab-btn-primary" @click="buildDialog = true">构建应用</button>
        <button v-else-if="phase !== 'idle'" class="ab-btn-ghost" @click="reset">重新开始</button>
      </header>

      <div v-show="layoutMode !== 'canvas-full'" class="ab-chat-body">
        <template v-if="phase === 'idle'">
          <div class="ab-hello">
            <div class="ab-hello-title">你想构建什么应用？</div>
            <div class="ab-hello-sub">描述需求，我来设计表结构、页面和审批流程</div>
            <div class="ab-suggestion-list">
              <button v-for="s in suggestions" :key="s.title" class="ab-suggestion" @click="startBuild(s.title + '：' + s.desc)">
                <span class="s-icon">{{ s.icon }}</span>
                <span><strong>{{ s.title }}</strong><br /><small>{{ s.desc }}</small></span>
              </button>
            </div>
          </div>
        </template>
        <template v-else>
          <div class="ab-msg user">{{ userPrompt }}</div>
          <div v-if="thinkingLines.length" class="ab-thinking">
            <div v-for="(l, i) in thinkingLines" :key="i" class="think-line">· {{ l }}</div>
          </div>
          <div v-if="streamingText" class="ab-msg ai">{{ streamingText }}<span class="caret" /></div>
          <!-- 06: 表清单 -->
          <div v-if="tables.length" class="ab-tables">
            <div v-for="t in tables" :key="t.name" class="ab-table-row" :class="'st-' + t.status" @click="t.status === 'done' && openTable(t)">
              <span class="st-icon">
                <span v-if="t.status === 'pending'">○</span>
                <span v-else-if="t.status === 'drawing'" class="st-spin" />
                <span v-else class="st-done">✓</span>
              </span>
              <span class="st-name">{{ t.name }}</span>
              <small class="st-count">{{ t.fields.length }} 字段</small>
            </div>
          </div>
          <!-- 10: 完成后收起过程成一行 -->
          <div v-if="phase === 'done'" class="ab-collapse">
            <details>
              <summary>构建过程（思考 {{ thinkingLines.length }} 步 · 画 {{ tables.length }} 张表 · 连 {{ relations.length }} 组关系 · 搭 {{ pageCards.length }} 个页面 · 审批流 {{ nodes.length }} 节点）</summary>
              <div class="ab-collapse-body">
                <div v-for="(l, i) in thinkingLines" :key="'c' + i" class="think-line">· {{ l }}</div>
              </div>
            </details>
            <div class="ab-result-cards">
              <button v-for="t in tables" :key="'r' + t.name" class="ab-result-card" @click="openTable(t)">
                📋 {{ t.name }}<small>{{ t.fields.length }} 字段</small>
              </button>
              <button class="ab-result-card" @click="flowOpen = true">🧭 审批流程（{{ nodes.length }} 节点 · {{ edges.length }} 连线）</button>
              <button v-for="p in pageCards" :key="'rp' + p.kind" class="ab-result-card" @click="openPagePreview(p.kind)">
                {{ p.icon }} {{ p.title }}
              </button>
            </div>
          </div>
        </template>
      </div>

      <!-- B/C: 对话回合（AI 改动的回执） -->
      <div v-if="chatTurns.length" class="ab-chat-turns">
        <div v-for="(t, i) in chatTurns" :key="'t' + i" class="ab-msg" :class="t.role === 'user' ? 'user' : 'ai'">{{ t.text }}</div>
        <div v-if="editing" class="ab-msg ai">正在改画布…<span class="caret" /></div>
      </div>

      <footer class="ab-input-area">
        <span v-if="changes.length" class="ab-change-chip" title="我改 / AI 改">
          🌿 {{ changes.length }} 处改动（我 {{ changeStats.mine }} · AI {{ changeStats.ai }}）
        </span>
        <span
          v-if="selectedTable"
          class="ab-ref-chip"
          title="当前引用的表"
        >📋 {{ selectedTable.name }}<button class="chip-x" @click="selectedTable = null">×</button></span>
        <input
          v-model="chatInput"
          class="ab-input"
          :placeholder="phase === 'idle' ? '例如：帮我搭一个合同审计系统' : '说「给这张表加个归档日期字段」…'"
          @keydown.enter="sendChat"
        />
        <button class="ab-btn-primary" :disabled="editing" @click="sendChat">{{ phase === 'idle' ? '发送' : '让 AI 改' }}</button>
      </footer>
    </section>

    <!-- 分隔线（17/18/20） -->
    <div v-if="layoutMode === 'split'" class="ab-divider" @mousedown.prevent="onDividerDown" />

    <!-- 画布栏 -->
    <section v-if="canvasVisible" class="ab-canvas">
      <header v-if="layoutMode === 'canvas-full'" class="ab-canvas-head">
        <button class="ab-btn-ghost" @click="exitCanvasFull">‹ 对话</button>
        <span class="ab-phase-chip">{{ phaseLabel }} · {{ progressPct }}%</span>
      </header>
      <!-- A: 全屏时底部进度条 -->
      <div v-if="layoutMode === 'canvas-full'" class="ab-fullscreen-progress">
        <i :style="{ width: progressPct + '%' }" />
      </div>

      <div v-if="phase === 'idle'" class="ab-canvas-empty">画布将在这里出现</div>

      <div v-else class="ab-canvas-body" ref="canvasBodyRef" @click="selectedTable = null; selectedNode = null; selectedRelation = ''">
        <!-- 表节点 -->
        <div
          v-for="(t, idx) in tables" :key="'cv' + t.name"
          class="ab-table-node"
          :class="{ 'is-drawing': t.status === 'drawing', 'is-selected': selectedTable === t, 'is-link-target': tableLinking.hover === t.name }"
          :style="{ left: 6 + idx * 24 + '%', top: 14 + (idx % 2) * 32 + '%' }"
          :data-table-name="t.name"
          @click.stop="openTable(t)"
        >
          <div class="tn-head">
            <span class="tn-title">{{ t.name }}</span>
            <span class="tn-plus" title="拖到另一张表建立关系" @mousedown="startTableLink(t.name, $event)" @click.stop>+</span>
          </div>
          <div v-for="f in t.fields" :key="f" class="tn-field" :class="{ 'is-new': !!changeOf(t.name, f) }">
            {{ f }}
            <em v-if="changeOf(t.name, f)" class="tg-badge">{{ changeOf(t.name, f)!.by === 'AI' ? 'AI' : '我' }}</em>
          </div>
        </div>
        <!-- 07: 关系连线（真实节点坐标，可选中删除） -->
        <svg class="ab-relations" v-if="['relating','pages','approval','done'].includes(phase)">
          <path
            v-for="r in relationPaths" :key="r.key" pathLength="100"
            class="rel" :class="{ 'rel-selected': selectedRelation === r.key }"
            :d="r.d" @click.stop="onRelationClick(r.key)"
          />
          <g
            v-if="selectedRelation && relationMid(selectedRelation)" class="rel-del"
            @click.stop="removeRelation(selectedRelation)"
          >
            <circle :cx="relationMid(selectedRelation)!.x" :cy="relationMid(selectedRelation)!.y" r="9" />
            <text :x="relationMid(selectedRelation)!.x" :y="relationMid(selectedRelation)!.y" dx="-0.5" dy="0.35">×</text>
          </g>
          <path v-if="tableLinkPreview" class="rel rel-preview" :d="tableLinkPreview" pathLength="100" />
        </svg>
        <!-- 04/05: 光标 -->
        <span v-for="c in cursors" :key="c.id" class="ab-cursor" :class="'c-' + c.kind" :style="{ left: c.x + '%', top: c.y + '%' }">
          <span class="cur-dot" /><span class="cur-tag">{{ c.kind === 'main' ? 'AI 主光标' : 'AI' }}</span>
        </span>

        <!-- 04: 光球从对话区飞入画布，落到主光标处 -->
        <span v-if="orbVisible" class="ab-orb" :style="orbStyle" />

        <!-- 08: 页面搭建（基于真实表结构，点开看预览） -->
        <div v-if="['pages','approval','done'].includes(phase)" class="ab-pages">
          <button
            v-for="(p, i) in pageCards" :key="p.kind"
            type="button" class="ab-page-card"
            @click.stop="openPagePreview(p.kind)"
          >
            <span class="pg-cursor" :class="{ 'pg-cursor2': i === 1 }" />
            {{ p.icon }} {{ p.title }}
            <small>{{ phase === 'pages' ? '搭建中…' : '点击预览' }}</small>
          </button>
        </div>

        <!-- 09/11: 审批泳道 -->
        <div v-if="['approval','done'].includes(phase)" class="ab-swimlanes" @click.stop ref="laneRef">
          <svg class="flow-edges">
            <g v-for="e in edgePaths" :key="e.key">
              <path :d="e.d" class="flow-edge" :class="{ 'is-selected': selectedEdge === e.key }" @click="onEdgeClick(e, $event)" />
              <g v-if="selectedEdge === e.key" class="flow-edge-del" @click.stop="removeEdge(e.key)">
                <circle :cx="e.mid.x" :cy="e.mid.y" r="9" />
                <text :x="e.mid.x" :y="e.mid.y" dx="-0.5" dy="0.35">×</text>
              </g>
            </g>
            <path v-if="linkPreview" :d="linkPreview" class="flow-edge flow-edge-preview" />
          </svg>
          <div
            v-for="(lane, li) in lanes" :key="lane" class="lane"
            :data-lane-index="li"
            :class="{ 'is-drop-target': dragging.active && dragging.overLane === li }"
          >
            <div class="lane-title">{{ lane }}</div>
            <button
              v-for="n in nodes.filter((x) => x.lane === li)" :key="n.id"
              class="lane-node" :class="{ 'is-selected': selectedNode === n, 'is-link-target': linking.hoverId === n.id, 'is-dragging': dragging.id === n.id }"
              :data-node-id="n.id"
              @click.stop="openNode(n)"
              @mousedown="startDragNode(n.id, $event)"
            >{{ n.name }}<span class="node-plus" title="拖动到另一个节点以连线" @mousedown="startLink(n.id, $event)">+</span></button>
          </div>
        </div>

        <!-- 14: 右上角改动徽标 -->
        <div v-if="changes.length" class="ab-change-badge" @click.stop="changesOpen = true">
          🌿 {{ changes.length }} 处改动（我 {{ changeStats.mine }} · AI {{ changeStats.ai }}）
        </div>
      </div>

      <!-- 21: 收起后的小标签 -->
      <button v-if="layoutMode === 'chat'" class="ab-canvas-tab" @click="layoutMode = 'split'">‹ 画布</button>
    </section>

    <!-- 属性面板 / 节点设置（11/12/13/16） -->
    <TgDialog v-model="inspectorOpen" :title="selectedTable ? '表属性 · ' + selectedTable.name : selectedNode ? '节点设置 · ' + selectedNode.name : ''" width="440px">
      <div v-if="selectedTable" class="inspector">
        <div v-for="f in selectedTable.fields" :key="f" class="ins-field" :class="{ 'is-new': !!changeOf(selectedTable!.name, f) }">
          <span>{{ f }}</span>
          <span class="ins-field-right">
            <em class="ins-type">{{ selectedTable.fieldTypes?.[f] || inferLabel(f) }}</em>
            <em v-if="changeOf(selectedTable!.name, f)" class="tg-badge">{{ changeOf(selectedTable!.name, f)!.by === 'AI' ? 'AI' : '我' }}</em>
            <button class="ins-del" title="删除字段" @click="removeField(selectedTable!, f)">×</button>
          </span>
        </div>
        <div class="ins-add">
          <input v-model="newField.name" class="ab-input" placeholder="新字段名（含「日期」自动识别）" @keydown.enter="addField" />
          <select v-model="newField.type" class="ab-select">
            <option v-for="ty in FIELD_TYPES" :key="ty">{{ ty }}</option>
          </select>
          <button class="ab-btn-primary" @click="addField">添加</button>
        </div>
        <button class="ab-btn-ghost" @click="aiEditTable">让 AI 补充建议字段</button>
      </div>
      <div v-else-if="selectedNode" class="inspector">
        <div class="ins-row"><label>节点名称</label><input class="ab-input" :value="selectedNode.name" /></div>
        <div class="ins-row"><label>处理人</label><select class="ab-select"><option>发起人</option><option>法务组</option><option>财务组</option><option>系统</option></select></div>
        <div class="ins-row"><label>时限</label><input class="ab-input" value="3 天" /></div>
      </div>
    </TgDialog>

    <!-- H: 改动明细（改了几处、谁改的） -->
    <TgDialog v-model="changesOpen" title="改动明细" width="420px">
      <div class="changes-summary">
        <span class="chip-mine">我改 {{ changeStats.mine }} 处</span>
        <span class="chip-ai">AI 改 {{ changeStats.ai }} 处</span>
      </div>
      <div class="changes-list">
        <div v-for="c in changes" :key="c.id" class="changes-row">
          <em class="tg-badge" :class="'by-' + c.by">{{ c.by === 'AI' ? 'AI' : '我' }}</em>
          <span class="changes-target">{{ c.target }}</span>
          <span class="changes-field">{{ c.field }}</span>
        </div>
      </div>
      <p class="changes-note">构建应用时这些改动会一起生效。</p>
    </TgDialog>

    <!-- G: 审批流程明细 -->
    <TgDialog v-model="flowOpen" title="审批流程" width="440px">
      <div class="flow-detail">
        <div class="fd-lanes">
          <div v-for="(lane, li) in lanes" :key="lane" class="fd-lane">
            <div class="fd-lane-title">{{ lane }}</div>
            <div v-for="n in nodes.filter((x) => x.lane === li)" :key="n.id" class="fd-node">{{ n.name }}</div>
            <div v-if="!nodes.some((x) => x.lane === li)" class="fd-node is-empty">—</div>
          </div>
        </div>
        <div class="fd-edges-title">流转连线（{{ edges.length }}）</div>
        <div class="fd-edges">
          <div v-for="e in edges" :key="edgeKey(e)" class="fd-edge">· {{ edgeLabel(e) }}</div>
        </div>
      </div>
    </TgDialog>

    <!-- F: 页面预览（列表页 / 表单页，字段来自真实表结构） -->
    <TgDialog v-model="pagePreviewOpen" :title="pagePreview?.title || '页面预览'" width="480px">
      <div v-if="pagePreview && primaryTable" class="page-preview">
        <template v-if="pagePreview.kind === 'list'">
          <div class="pp-toolbar">
            <span class="pp-title">{{ pagePreview.title }}</span>
            <span class="pp-btn">＋ 新建</span>
          </div>
          <div class="pp-table">
            <div class="pp-head">
              <div v-for="f in primaryTable.fields" :key="'h' + f" class="pp-cell" :style="{ width: cellWidth(f) }">{{ f }}</div>
            </div>
            <div v-for="row in 3" :key="'row' + row" class="pp-row">
              <div v-for="f in primaryTable.fields" :key="f" class="pp-cell" :style="{ width: cellWidth(f) }"><i /></div>
            </div>
          </div>
          <p class="pp-note">按「{{ primaryTable.name }}」的字段生成，构建后可在多维表格中录入数据。</p>
        </template>
        <template v-else>
          <div class="pp-form">
            <label v-for="f in primaryTable.fields" :key="f" class="pp-field">
              <span class="pp-label">{{ f }}</span>
              <span class="pp-control">{{ controlHint(f) }}</span>
            </label>
          </div>
          <p class="pp-note">按「{{ primaryTable.name }}」的字段生成，字段类型随构建一起生效。</p>
        </template>
      </div>
    </TgDialog>

    <!-- 23: 构建确认 -->
    <TgDialog v-model="buildDialog" title="构建应用" width="380px">
      <p class="bd-line">将把全部改动一次性生效：</p>
      <ul class="bd-list">
        <li>{{ tables.length }} 张表（含 {{ changes.length }} 处改动）</li>
        <li>落到目标项目的知识库里，作为可编辑的多维表格</li>
      </ul>
      <div class="bd-targets">
        <label class="bd-target">
          <span>项目</span>
          <select v-model="targetProjectId" class="ab-select">
            <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.emoji }} {{ p.name }}</option>
          </select>
        </label>
        <label class="bd-target">
          <span>知识库</span>
          <select v-model="targetSpaceId" class="ab-select">
            <option value="">默认知识库</option>
            <option v-for="sp in spaces" :key="sp.id" :value="sp.id">{{ sp.name }}</option>
          </select>
        </label>
      </div>
      <p v-if="appliedResult?.errors.length" class="bd-errors">
        上次未建成：{{ appliedResult.errors.join('；') }}
      </p>
      <template #footer>
        <button class="ab-btn-ghost" @click="buildDialog = false">取消</button>
        <button class="ab-btn-primary" :disabled="applying || !targetProjectId" @click="confirmBuild">
          {{ applying ? '构建中…' : '开始构建' }}
        </button>
      </template>
    </TgDialog>
  </div>
</template>

<style scoped>
.ab-shell { position: relative; display: flex; height: 100vh; overflow: hidden; background: #fff; }

.ab-sessions { width: 220px; flex-shrink: 0; border-right: 1px solid rgba(15,23,42,.08); padding: 12px; animation: slidein .16s cubic-bezier(.2,.8,.3,1); }
@keyframes slidein { from { opacity: 0; margin-left: -220px; } }
.ab-sessions-title { font-size: 12px; color: #64748b; margin-bottom: 8px; }
.ab-sessions-new { width: 100%; height: 32px; margin-bottom: 10px; font-size: 12.5px; }
.ab-sessions-empty { font-size: 12px; color: #94a3b8; margin: 6px 0; line-height: 1.6; }
.ab-session-row { display: flex; align-items: center; gap: 4px; border-radius: var(--tg-radius-sm); }
.ab-session-row:hover { background: rgba(15,23,42,.05); }
.ab-session-row.is-active { background: var(--tg-blue-soft); color: var(--tg-blue); }
.ab-session-item { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; text-align: left; padding: 8px 10px; border-radius: var(--tg-radius-sm); border: none; background: transparent; cursor: pointer; font-size: 13px; }
.ab-session-item:hover { background: rgba(15,23,42,.05); }
.ab-session-row.is-active .ab-session-item { background: transparent; }
.ab-session-item.is-active { background: var(--tg-blue-soft); color: var(--tg-blue); }
.ab-session-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ab-session-item .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex-shrink: 0; }
.ab-session-del { width: 22px; height: 22px; flex-shrink: 0; border: none; background: transparent; color: #94a3b8; cursor: pointer; border-radius: 6px; font-size: 14px; line-height: 1; }
.ab-session-del:hover { background: rgba(15,23,42,.08); color: #ef4444; }

/* A: 全屏形态下对话缩成底部一条（进度条 + 输入框）。 */
.ab-chat { display: flex; flex-direction: column; min-width: 0; }
.ab-chat.is-fullscreen-bar {
  position: absolute;
  left: 0; right: 0; bottom: 0;
  width: 100%;
  height: auto;
  z-index: 20;
  background: rgba(255, 255, 255, .96);
  backdrop-filter: blur(12px);
  border-top: 1px solid rgba(15, 23, 42, .1);
  box-shadow: 0 -8px 32px rgba(15, 23, 42, .08);
}
.ab-chat.is-fullscreen-bar .ab-chat-head { border-bottom: none; }
.ab-chat.is-fullscreen-bar .ab-chat-body,
.ab-chat.is-fullscreen-bar .ab-chat-turns { display: none; }
.ab-fullscreen-progress {
  position: absolute;
  left: 0; right: 0; bottom: 0;
  height: 2px;
  background: rgba(15, 23, 42, .08);
  z-index: 21;
}
.ab-fullscreen-progress i {
  display: block;
  height: 100%;
  background: var(--tg-blue);
  transition: width .3s cubic-bezier(.2, .8, .3, 1);
}
.ab-chat-turns { display: flex; flex-direction: column; gap: 8px; padding: 0 16px 8px; }
.ab-chat-head { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid rgba(15,23,42,.08); }
.ab-chat-head strong { font-size: 14px; }
.ab-icon-btn { width: 28px; height: 28px; border: 1px solid rgba(15,23,42,.12); border-radius: var(--tg-radius-sm); background: #fff; cursor: pointer; }
.ab-phase-chip { font-size: 12px; color: var(--tg-blue); background: var(--tg-blue-soft); border-radius: var(--tg-radius-pill); padding: 2px 10px; }
.ab-mode-chip { font-size: 11px; border-radius: var(--tg-radius-pill); padding: 2px 9px; border: 1px solid; }
.ab-mode-chip.mode-ai { color: #7c3aed; border-color: rgba(124,58,237,.35); background: rgba(124,58,237,.08); }
.ab-mode-chip.mode-local { color: #64748b; border-color: rgba(15,23,42,.15); background: rgba(15,23,42,.04); }
.ab-chat-body { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
.ab-hello-title { font-size: 20px; font-weight: 600; }
.ab-hello-sub { color: #64748b; font-size: 13px; margin: 4px 0 16px; }
.ab-suggestion-list { display: flex; flex-direction: column; gap: 8px; max-width: 420px; }
.s-icon { font-size: 20px; }
.ab-suggestion { display: flex; gap: 12px; align-items: center; padding: 12px; border-radius: var(--tg-radius-md); border: 1px solid rgba(15,23,42,.1); background: #fff; cursor: pointer; text-align: left; font-size: 13.5px; transition: border-color .16s cubic-bezier(.2,.8,.3,1), box-shadow .16s, transform .16s; }
.ab-suggestion:hover { border-color: var(--tg-blue); box-shadow: 0 4px 16px rgba(51,144,236,.15); transform: translateY(-1px); }
.ab-suggestion small { color: #64748b; }
.ab-msg { padding: 10px 14px; border-radius: var(--tg-radius-md); max-width: 85%; white-space: pre-wrap; font-size: 13.5px; line-height: 1.6; }
.ab-msg.user { align-self: flex-end; background: var(--tg-blue); color: #fff; }
.ab-msg.ai { align-self: flex-start; background: rgba(15,23,42,.04); }
.caret { display: inline-block; width: 2px; height: 1em; background: var(--tg-blue); vertical-align: text-bottom; animation: blink 1s steps(2) infinite; margin-left: 2px; }
@keyframes blink { 50% { opacity: 0; } }
.ab-thinking { align-self: flex-start; padding: 6px 12px; border-left: 2px solid var(--tg-blue-soft); color: #64748b; font-size: 12.5px; }
.think-line { animation: fadein .3s ease; }
@keyframes fadein { from { opacity: 0; transform: translateY(3px); } }

.ab-tables { align-self: stretch; border: 1px solid rgba(15,23,42,.1); border-radius: var(--tg-radius-md); overflow: hidden; }
.ab-table-row { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-bottom: 1px solid rgba(15,23,42,.06); cursor: pointer; font-size: 13px; }
.ab-table-row:last-child { border-bottom: none; }
.ab-table-row:hover { background: rgba(15,23,42,.03); }
.st-spin { display: inline-block; width: 14px; height: 14px; border: 2px solid var(--tg-blue-soft); border-top-color: var(--tg-blue); border-radius: 50%; animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.st-done { color: #22a55e; font-weight: 700; }
.st-count { margin-left: auto; color: #94a3b8; }

.ab-collapse summary { cursor: pointer; font-size: 12.5px; color: #64748b; }
.ab-collapse-body { padding: 6px 0 0 12px; }
.ab-result-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
.ab-result-card { padding: 12px; border-radius: var(--tg-radius-md); border: 1px solid rgba(15,23,42,.1); background: #fff; cursor: pointer; text-align: left; font-size: 13px; display: flex; flex-direction: column; gap: 4px; }
.ab-result-card:hover { border-color: var(--tg-blue); }
.ab-result-card small { color: #94a3b8; font-size: 11.5px; }

.ab-input-area { display: flex; gap: 8px; align-items: center; padding: 12px 14px; border-top: 1px solid rgba(15,23,42,.08); }
.ab-input { flex: 1; min-width: 0; height: 36px; padding: 0 12px; border-radius: var(--tg-radius-md); border: 1px solid rgba(15,23,42,.14); background: #fff; font-size: 13.5px; outline: none; }
.ab-input:focus { border-color: var(--tg-blue); box-shadow: 0 0 0 3px var(--tg-blue-soft); }
.ab-select { height: 36px; border-radius: var(--tg-radius-md); border: 1px solid rgba(15,23,42,.14); padding: 0 8px; background: #fff; }
.ab-btn-primary { height: 36px; padding: 0 16px; border-radius: var(--tg-radius-md); border: none; background: var(--tg-blue); color: #fff; cursor: pointer; font-size: 13.5px; min-width: 72px; flex-shrink: 0; }
.ab-btn-primary:hover { background: var(--tg-blue-hover); }
.ab-btn-primary:disabled { opacity: .5; cursor: not-allowed; }
.ab-btn-ghost { height: 36px; padding: 0 16px; border-radius: var(--tg-radius-md); border: 1px solid rgba(15,23,42,.14); background: #fff; cursor: pointer; font-size: 13.5px; }
.ab-change-chip { font-size: 12px; color: #16a34a; background: rgba(34,165,94,.1); border-radius: var(--tg-radius-pill); padding: 3px 10px; white-space: nowrap; flex-shrink: 0; }

.ab-divider { width: 5px; cursor: col-resize; background: transparent; position: relative; flex-shrink: 0; }
.ab-divider::after { content: ''; position: absolute; inset: 0 2px; border-radius: 3px; transition: background .16s; }
.ab-divider:hover::after, .dragging .ab-divider::after { background: var(--tg-blue); }

.ab-canvas { flex: 1; position: relative; min-width: 0; background: rgba(15,23,42,.02); }
.ab-canvas-head { display: flex; align-items: center; gap: 12px; padding: 10px 14px; border-bottom: 1px solid rgba(15,23,42,.08); }
.ab-canvas-empty { position: absolute; inset: 0; display: grid; place-items: center; color: #94a3b8; font-size: 14px; }
.ab-canvas-body { position: absolute; inset: 0; }
.ab-table-node { position: absolute; min-width: 180px; background: #fff; border: 1px solid rgba(15,23,42,.12); border-radius: var(--tg-radius-md); box-shadow: 0 8px 24px rgba(15,23,42,.08); font-size: 12.5px; overflow: hidden; animation: nodein .3s cubic-bezier(.2,.8,.3,1); cursor: pointer; }
@keyframes nodein { from { opacity: 0; transform: translateY(8px) scale(.97); } }
.ab-table-node.is-selected { border-color: var(--tg-blue); box-shadow: 0 0 0 3px var(--tg-blue-soft); }
.tn-head { padding: 8px 12px; background: rgba(51,144,236,.08); font-weight: 600; display: flex; align-items: center; gap: 6px; }
.tn-title { flex: 1; min-width: 0; }
.tn-plus { flex-shrink: 0; width: 18px; height: 18px; border-radius: 50%; background: #fff; border: 1px solid var(--tg-blue); color: var(--tg-blue); font-size: 12px; line-height: 16px; text-align: center; cursor: crosshair; user-select: none; }
.tn-plus:hover { background: var(--tg-blue); color: #fff; }
.ab-table-node.is-link-target { border-color: var(--tg-blue); box-shadow: 0 0 0 3px var(--tg-blue-soft); }
.tn-field { padding: 6px 12px; border-top: 1px solid rgba(15,23,42,.05); position: relative; }
.tn-field.is-new { background: rgba(34,165,94,.12); color: #15803d; }
.tg-badge { position: absolute; right: 8px; top: 50%; transform: translateY(-50%); font-style: normal; font-size: 10px; background: #16a34a; color: #fff; border-radius: 4px; padding: 1px 5px; }
.ab-table-node.is-drawing { animation: pulse 1s ease infinite; }
@keyframes pulse { 50% { box-shadow: 0 0 0 6px var(--tg-blue-soft); } }

.ab-relations { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
.rel { stroke: var(--tg-blue); stroke-width: 2; fill: none; stroke-dasharray: 400; stroke-dashoffset: 400; animation: drawline 1s cubic-bezier(.2,.8,.3,1) forwards; pointer-events: stroke; cursor: pointer; }
.rel:hover { stroke-width: 3; }
.rel.rel-selected { stroke: #dc2626; stroke-width: 3; stroke-dasharray: none; animation: none; }
.rel.rel-preview { stroke-dasharray: 6 4; animation: none; opacity: .85; pointer-events: none; }
.rel-del { pointer-events: auto; cursor: pointer; }
.rel-del circle { fill: #dc2626; }
.rel-del text { fill: #fff; font-size: 12px; text-anchor: middle; dominant-baseline: central; pointer-events: none; }
.rel2 { animation-delay: .5s; }
@keyframes drawline { to { stroke-dashoffset: 0; } }

.ab-cursor { position: absolute; z-index: 5; display: flex; align-items: center; gap: 4px; animation: cursorin .35s cubic-bezier(.2,.8,.3,1); transition: left .4s cubic-bezier(.2,.8,.3,1), top .4s cubic-bezier(.2,.8,.3,1); pointer-events: none; }
/* 飞入改由光球负责，光标只在落点淡入出现。 */
@keyframes cursorin { from { opacity: 0; transform: scale(.6); } }
/* J: 光球本体（发光圆点，飞行靠 inline transition）。 */
.ab-orb { position: absolute; z-index: 6; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; background: var(--tg-blue); box-shadow: 0 0 12px 4px rgba(51,144,236,.5), 0 0 36px 14px rgba(51,144,236,.22); pointer-events: none; }
.cur-dot { width: 12px; height: 12px; border-radius: 50%; background: var(--tg-blue); box-shadow: 0 0 0 4px var(--tg-blue-soft); }
.cur-tag { font-size: 10px; background: var(--tg-blue); color: #fff; border-radius: 4px; padding: 1px 5px; white-space: nowrap; }
.ab-cursor.c-sub .cur-dot { width: 9px; height: 9px; background: #7c3aed; box-shadow: 0 0 0 3px rgba(124,58,237,.15); }
.ab-cursor.c-sub .cur-tag { background: #7c3aed; }

.ab-pages { position: absolute; right: 12px; bottom: 12px; display: flex; gap: 10px; }
.ab-page-card { background: #fff; border: 1px solid rgba(15,23,42,.12); border-radius: var(--tg-radius-md); padding: 10px 14px; font-size: 12.5px; box-shadow: 0 8px 24px rgba(15,23,42,.08); animation: nodein .4s cubic-bezier(.2,.8,.3,1); display: flex; gap: 8px; align-items: center; cursor: pointer; }
.ab-page-card:hover { border-color: var(--tg-blue); transform: translateY(-1px); box-shadow: 0 12px 32px rgba(15,23,42,.14); }
.ab-page-card small { color: #94a3b8; }
.pg-cursor { width: 8px; height: 8px; border-radius: 50%; background: var(--tg-blue); animation: pulse 1.2s ease infinite; }
.pg-cursor2 { background: #7c3aed; animation-delay: .4s; }

.ab-swimlanes { position: absolute; left: 4%; right: 4%; bottom: 70px; display: flex; gap: 10px; animation: nodein .4s cubic-bezier(.2,.8,.3,1); }
.lane { flex: 1; position: relative; z-index: 1; background: rgba(255,255,255,.7); border: 1px dashed rgba(15,23,42,.15); border-radius: var(--tg-radius-md); padding: 10px; min-height: 110px; }
.lane-title { font-size: 12px; font-weight: 600; color: #64748b; margin-bottom: 8px; }
.lane-node { position: relative; display: block; width: 100%; margin-bottom: 8px; padding: 8px 10px; border-radius: var(--tg-radius-sm); border: 1px solid rgba(15,23,42,.12); background: #fff; cursor: pointer; font-size: 12.5px; text-align: left; }
.lane-node.is-selected { border-color: var(--tg-blue); box-shadow: 0 0 0 3px var(--tg-blue-soft); }
.node-plus { position: absolute; right: -9px; top: 50%; transform: translateY(-50%); width: 18px; height: 18px; border-radius: 50%; background: #fff; border: 1px solid var(--tg-blue); color: var(--tg-blue); font-size: 12px; line-height: 16px; text-align: center; cursor: crosshair; user-select: none; }
.node-plus:hover { background: var(--tg-blue); color: #fff; }
.lane-node.is-link-target { border-color: var(--tg-blue); box-shadow: 0 0 0 3px var(--tg-blue-soft); }
.flow-edges { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; z-index: 2; }
.flow-edge { fill: none; stroke: var(--tg-blue); stroke-width: 2; stroke-dasharray: 6 4; opacity: .75; cursor: pointer; pointer-events: stroke; }
.flow-edge:hover { stroke-width: 3; opacity: 1; }
.flow-edge.is-selected { stroke: #dc2626; stroke-width: 3; opacity: 1; }
.flow-edge-del { pointer-events: auto; cursor: pointer; }
.flow-edge-del circle { fill: #dc2626; }
.flow-edge-del text { fill: #fff; font-size: 12px; text-anchor: middle; dominant-baseline: central; pointer-events: none; }
.flow-edge-preview { stroke-dasharray: 4 4; opacity: .9; }
.lane.is-drop-target { border-color: var(--tg-blue); background: rgba(51,144,236,.08); }
.lane-node.is-dragging { opacity: .5; }

.ab-change-badge { position: absolute; top: 12px; right: 12px; z-index: 6; background: #fff; border: 1px solid rgba(34,165,94,.4); color: #16a34a; border-radius: var(--tg-radius-pill); padding: 5px 12px; font-size: 12.5px; box-shadow: 0 4px 16px rgba(15,23,42,.08); }

.ab-canvas-tab { position: absolute; right: 0; top: 50%; transform: translateY(-50%); writing-mode: vertical-rl; padding: 14px 6px; border-radius: var(--tg-radius-md) 0 0 var(--tg-radius-md); border: 1px solid rgba(15,23,42,.12); border-right: none; background: #fff; cursor: pointer; font-size: 13px; box-shadow: -4px 0 16px rgba(15,23,42,.08); }
.ab-canvas-tab:hover { color: var(--tg-blue); }

.inspector { display: flex; flex-direction: column; gap: 10px; }
.ins-field { padding: 8px 12px; border-radius: var(--tg-radius-sm); background: rgba(15,23,42,.03); font-size: 13px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ins-field.is-new { background: rgba(34,165,94,.12); color: #15803d; }
.ins-field-right { display: inline-flex; align-items: center; gap: 6px; }
.ins-type { font-style: normal; font-size: 11px; color: #64748b; background: rgba(15,23,42,.05); border-radius: 4px; padding: 1px 6px; }
.ins-del { border: none; background: transparent; cursor: pointer; color: #94a3b8; font-size: 14px; line-height: 1; padding: 0 2px; }
.ins-del:hover { color: #dc2626; }
.changes-summary { display: flex; gap: 8px; margin-bottom: 12px; }
.changes-summary span { font-size: 12px; border-radius: var(--tg-radius-pill); padding: 3px 10px; }
.chip-mine { color: var(--tg-blue); background: var(--tg-blue-soft); }
.chip-ai { color: #7c3aed; background: rgba(124,58,237,.1); }
.changes-list { display: flex; flex-direction: column; gap: 6px; max-height: 320px; overflow-y: auto; }
.changes-row { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: var(--tg-radius-sm); background: rgba(15,23,42,.03); font-size: 13px; }
.changes-target { color: #475569; }
.changes-field { margin-left: auto; color: #15803d; font-weight: 500; }
.changes-note { margin: 12px 0 0; font-size: 12px; color: #94a3b8; }
.tg-badge.by-me { background: var(--tg-blue); }
.tg-badge.by-AI { background: #7c3aed; }
.ins-field.is-new { background: rgba(34,165,94,.12); color: #15803d; }
.ins-add { display: flex; gap: 8px; }
.ins-add .ab-input { height: 32px; font-size: 12.5px; }
.ins-add .ab-btn-primary { height: 32px; min-width: 56px; }
.ins-row { display: flex; align-items: center; gap: 10px; }
.ins-row label { width: 64px; font-size: 13px; color: #64748b; flex-shrink: 0; }
.ins-row .ab-input, .ins-row .ab-select { flex: 1; }

.ab-ref-chip { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--tg-blue); background: var(--tg-blue-soft); border-radius: var(--tg-radius-pill); padding: 4px 10px; white-space: nowrap; flex-shrink: 0; }
.chip-x { border: none; background: transparent; color: inherit; cursor: pointer; font-size: 13px; line-height: 1; padding: 0; }

.bd-line { margin: 0 0 8px; font-size: 13.5px; }
.bd-list { margin: 0 0 8px 18px; font-size: 13.5px; line-height: 1.8; }
.bd-targets { display: flex; flex-direction: column; gap: 8px; margin: 10px 0 0; }
.bd-target { display: flex; align-items: center; gap: 10px; font-size: 13px; color: #64748b; }
.bd-target span { width: 48px; flex-shrink: 0; }
.bd-target .ab-select { flex: 1; min-width: 0; }
.bd-errors { margin: 10px 0 0; font-size: 12.5px; color: #b45309; background: rgba(245,158,11,.1); border-radius: var(--tg-radius-sm); padding: 8px 10px; line-height: 1.6; }

/* G: 审批流程明细 */
.flow-detail { display: flex; flex-direction: column; gap: 12px; }
.fd-lanes { display: flex; gap: 10px; }
.fd-lane { flex: 1; display: flex; flex-direction: column; gap: 6px; background: rgba(15,23,42,.03); border-radius: var(--tg-radius-md); padding: 10px; }
.fd-lane-title { font-size: 12px; font-weight: 600; color: #64748b; margin-bottom: 2px; }
.fd-node { background: #fff; border: 1px solid rgba(15,23,42,.1); border-radius: var(--tg-radius-sm); padding: 7px 10px; font-size: 12.5px; }
.fd-node.is-empty { border-style: dashed; color: #94a3b8; text-align: center; }
.fd-edges-title { font-size: 12.5px; font-weight: 600; color: #475569; }
.fd-edges { display: flex; flex-direction: column; gap: 4px; }
.fd-edge { font-size: 12.5px; color: #475569; background: rgba(15,23,42,.03); border-radius: var(--tg-radius-sm); padding: 5px 10px; }

/* F: 页面预览 */
.page-preview { display: flex; flex-direction: column; gap: 12px; }
.pp-toolbar { display: flex; align-items: center; justify-content: space-between; }
.pp-title { font-size: 14px; font-weight: 600; }
.pp-btn { font-size: 12.5px; color: #fff; background: var(--tg-blue); border-radius: var(--tg-radius-sm); padding: 4px 12px; }
.pp-table { border: 1px solid rgba(15,23,42,.1); border-radius: var(--tg-radius-md); overflow: hidden; }
.pp-head { display: flex; background: rgba(15,23,42,.04); border-bottom: 1px solid rgba(15,23,42,.08); }
.pp-row { display: flex; border-bottom: 1px solid rgba(15,23,42,.05); }
.pp-row:last-child { border-bottom: none; }
.pp-cell { padding: 7px 10px; font-size: 12px; color: #475569; white-space: nowrap; flex-shrink: 0; }
.pp-row .pp-cell { display: flex; align-items: center; }
.pp-row .pp-cell i { display: inline-block; height: 8px; width: 70%; background: rgba(15,23,42,.12); border-radius: 4px; }
.pp-note { margin: 0; font-size: 12px; color: #94a3b8; line-height: 1.6; }
.pp-form { display: flex; flex-direction: column; gap: 10px; }
.pp-field { display: flex; align-items: center; gap: 12px; }
.pp-label { width: 88px; flex-shrink: 0; font-size: 12.5px; color: #475569; }
.pp-control { flex: 1; font-size: 12.5px; color: #94a3b8; background: #fff; border: 1px solid rgba(15,23,42,.14); border-radius: var(--tg-radius-md); padding: 7px 12px; }

@media (prefers-reduced-motion: reduce) {
  .ab-shell *, .ab-shell *::before, .ab-shell *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; }
}
</style>

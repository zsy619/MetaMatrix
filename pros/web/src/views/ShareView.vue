<script setup lang="ts">
import { useAuthStore } from '../stores/auth'

/**
 * 分享页（公开入口）。
 *
 * 角色决定访客能做什么：view 只读、comment 可评论、edit 可编辑并保存；
 * 禁止复制时屏蔽复制事件并隐藏导出入口；水印按访客标识生成（048）。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { addShareComment, fetchSharedDoc, getNodeDataScoped, updateShareContent } from '../api/knowledge'
import { applyHydratedSheetToBlock } from '../utils/shareDatabaseHydrate'
import type { SharedDoc } from '../api/knowledge'
import SharedCanvasView from '../components/knowledge/SharedCanvasView.vue'
import MindmapPreview from '../components/knowledge/MindmapPreview.vue'
import SheetPreview from '../components/knowledge/SheetPreview.vue'
import AppLoading from '../components/common/AppLoading.vue'
import { sanitizeShareHtml } from '../utils/rteHtmlSanitize'
import { formatDateTime, formatDate } from '../utils/formatDate'
import { reportShareExportAttempt } from '../api/shareExportPolicy'
import type { ShareExportFormat } from '../api/shareExportPolicy'
import { shareExportFormats, shareExportLabel } from '../utils/shareExportOptions'
import { downloadBlob, runShareExport } from '../utils/shareExportRunner'

const route = useRoute()
const doc = ref<SharedDoc | null>(null)
const error = ref('')
const embedBlocked = ref('')
const loading = ref(true)
const password = ref('')
const needsPassword = ref(false)
const commentText = ref('')
const comments = ref<{ id: string; content: string; createdAt: string }[]>([])
const editing = ref(false)
const contentRef = ref<HTMLElement | null>(null)
const editHtml = ref('')
const saving = ref(false)

const roleLabel: Record<string, string> = {
  view: '只读分享',
  comment: '可评论分享',
  edit: '可编辑分享',
}

/** 访客标识：用于水印与默认昵称。 */
const visitor = ref('访客')
const visitorId = ref('')

const role = computed(() => (doc.value ? roleLabel[doc.value.role] ?? '分享' : ''))

/**
 * 分享页正文：输出前净化一次。
 *
 * 正文来自用户输入（粘贴 / 导入 / 协同编辑），分享页用 v-html 直出，
 * 不净化就等于把 `<script>`、`on*` 事件、`javascript:` 协议一起公开出去。
 */
const safeHtml = computed(() => sanitizeShareHtml(doc.value?.html))
const canComment = computed(() => doc.value?.role === 'comment' || doc.value?.role === 'edit')
/** 只有富文本文档能在分享页回写正文。 */
const canEdit = computed(() => doc.value?.role === 'edit' && (doc.value?.kind ?? 'doc') === 'doc')
const allowCopy = computed(() => doc.value?.allowCopy !== false)
/**
 * 导出策略：服务端下发 allowedExports / exportsBlocked。
 *
 * 完全禁止导出时，页面要拦住「打印 / 另存为」这两条最常见的导出路径，
 * 并在打印样式里把正文藏掉——否则访客截图或另存就能拿到内容。
 */
const sharePolicy = computed(
  () => (doc.value as (SharedDoc & { exportsBlocked?: boolean; allowedExports?: string[] }) | null),
)
const exportsBlocked = computed(() => sharePolicy.value?.exportsBlocked === true)
const allowedExports = computed(() => sharePolicy.value?.allowedExports ?? [])
/** 分享页真正展示的导出格式（白名单为空 / 完全禁止时不展示任何入口）。 */
const exportFormats = computed(() => shareExportFormats(sharePolicy.value))
const exporting = ref('')

/**
 * 访客导出：先向服务端报备并确认策略允许，再在浏览器里生成文件。
 *
 * 服务端每次导出动作都会留痕（share.export / share.export.blocked），
 * 所以这里的上报不能省——它是「谁在什么时候把正文带走了」的唯一定位点。
 */
async function onExport(format: ShareExportFormat) {
  if (exportsBlocked.value || !exportFormats.value.includes(format)) {
    ElMessage.warning('该分享不允许导出')
    return
  }
  const token = String(route.params.token || '')
  const allowed = await reportShareExportAttempt(token, format)
  if (!allowed) {
    ElMessage.warning(`该分享不允许导出${shareExportLabel(format)}`)
    return
  }
  exporting.value = format
  try {
    const { blob, filename } = await runShareExport({
      html: safeHtml.value,
      title: doc.value?.title || '未命名文档',
      format,
      element: contentRef.value,
    })
    downloadBlob(blob, filename)
  } catch (error) {
    ElMessage.error(`导出${shareExportLabel(format)}失败：${(error as Error)?.message || '未知错误'}`)
  } finally {
    exporting.value = ''
  }
}
/** 内容类型：doc | canvas | mindmap | sheet。 */
const kind = computed(() => doc.value?.kind ?? 'doc')
/** 失效说明页的标题：区分「已撤销 / 已过期 / 已用过 / 无权限」。 */
const expiredTitle = computed(() => {
  if (!error.value) return ''
  if (error.value.includes('撤销')) return '分享已撤销'
  if (error.value.includes('有效期')) return '分享已过期'
  if (error.value.includes('一次性')) return '分享已使用'
  if (error.value.includes('权限')) return '无法访问'
  return '链接不可用'
})
/** 正文是否已解锁（导图 / 表格没有 HTML 正文）。 */
const hasContent = computed(() => {
  if (!doc.value) return false
  if (kind.value === 'mindmap' || kind.value === 'sheet') return Boolean(doc.value.data)
  if (kind.value === 'canvas') return Boolean(doc.value.canvas)
  return Boolean(doc.value.html)
})

/** 水印文案：昵称 + 时间（048）。 */
const watermark = computed(() => `${visitor.value} · ${formatDate(new Date())}`)

async function load() {
  loading.value = true
  error.value = ''
  try {
    doc.value = await fetchSharedDoc(String(route.params.token ?? ''), password.value)
    needsPassword.value = doc.value.requiresPassword
    editHtml.value = doc.value.html
  } catch (err) {
    error.value = (err as Error).message || '分享链接无效或已过期'
  } finally {
    loading.value = false
  }
}

/** 口令解锁：带上口令重新取正文。 */
async function unlock() {
  loading.value = true
  try {
    doc.value = await fetchSharedDoc(String(route.params.token ?? ''), password.value)
    if (doc.value.requiresPassword) {
      error.value = '口令不正确'
    } else {
      needsPassword.value = false
      error.value = ''
      editHtml.value = doc.value.html
    }
  } catch (err) {
    error.value = (err as Error).message || '口令不正确'
  } finally {
    loading.value = false
  }
}

/** 评论：分享页角色落地（066）。 */
async function submitComment() {
  const content = commentText.value.trim()
  if (!content) return
  try {
    const created = await addShareComment(String(route.params.token ?? ''), password.value, content)
    comments.value.unshift(created)
    commentText.value = ''
    ElMessage.success('评论已提交')
  } catch (err) {
    ElMessage.error((err as Error).message || '评论失败')
  }
}

/** 保存正文：role=edit 时可回写（067）。 */
async function saveContent() {
  saving.value = true
  try {
    // 入库前也净化一次：不让危险标记留在库里（展示时净化只是最后一道防线）。
    await updateShareContent(
      String(route.params.token ?? ''),
      password.value,
      sanitizeShareHtml(editHtml.value),
    )
    ElMessage.success('已保存')
    editing.value = false
  } catch (err) {
    ElMessage.error((err as Error).message || '保存失败')
  } finally {
    saving.value = false
  }
}

/** 禁止复制时拦截复制事件（068）。 */
function onCopy(event: ClipboardEvent) {
  if (allowCopy.value) return
  event.preventDefault()
  ElMessage.warning('该分享已关闭复制功能')
}

/** 禁止导出时拦掉打印 / 另存。 */
function onKeyDown(event: KeyboardEvent) {
  if (!exportsBlocked.value) return
  const key = event.key.toLowerCase()
  if ((event.metaKey || event.ctrlKey) && (key === 'p' || key === 's')) {
    event.preventDefault()
    ElMessage.warning('该分享仅允许在线查看，不能打印或另存')
  }
}

onMounted(() => {
  visitorId.value = localStorage.getItem('metamatrix:visitor') ?? ''
  visitor.value = visitorId.value || `访客 ${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  localStorage.setItem('metamatrix:visitor', visitor.value)
  document.addEventListener('copy', onCopy)
  document.addEventListener('keydown', onKeyDown)
  void load()
})

watch(
  () => [loading.value, doc.value?.html, doc.value?.projectId, doc.value?.embedOrigins] as const,
  async ([isLoading]) => {
    if (isLoading) return
    await enforceEmbedPolicy(doc.value?.embedOrigins)
    await nextTick()
    if (!embedBlocked.value) await hydrateHiddenDatabaseBlocks(contentRef.value)
  },
)

const FRAME_SHELL_PATH = /\/(?:api\/)?knowledge\/shares\/[^/]+\/frame\/?$/
const EMBED_PROOF_MSG = 'mm-share-embed-proof'
const EMBED_PROOF_READY = 'mm-share-embed-proof-ready'

/** 壳可能同源（/api 反代）或在 VITE_API_BASE 绝对源上。 */
function embedShellOrigins(): Set<string> {
  const origins = new Set<string>([window.location.origin])
  const apiBase = String(import.meta.env.VITE_API_BASE || '/api').trim()
  try {
    if (/^https?:\/\//i.test(apiBase)) origins.add(new URL(apiBase).origin)
  } catch {
    /* ignore */
  }
  return origins
}

/** 向 API 校验壳签发的短时 HMAC（ef/eexp）；无密钥无法伪造。 */
async function verifyEmbedProof(token: string, ef: string, eexp: string): Promise<boolean> {
  if (!token || !ef || !eexp) return false
  try {
    const q = new URLSearchParams({ ef, eexp })
    const res = await fetch(
      `/api/knowledge/shares/${encodeURIComponent(token)}/embed-check?${q.toString()}`,
      { headers: { Accept: 'application/json' }, cache: 'no-store' },
    )
    if (!res.ok) return false
    const body = (await res.json()) as { ok?: boolean }
    return body?.ok === true
  } catch {
    return false
  }
}

/** 等待壳页 postMessage 下发的 proof（校验 event.origin）；不接受 URL 上的 ef/eexp。 */
function waitEmbedProofFromShell(token: string, timeoutMs = 8000): Promise<{ ef: string; eexp: string } | null> {
  const allowed = embedShellOrigins()
  return new Promise((resolve) => {
    let done = false
    const finish = (v: { ef: string; eexp: string } | null) => {
      if (done) return
      done = true
      window.removeEventListener('message', onMsg)
      resolve(v)
    }
    const onMsg = (ev: MessageEvent) => {
      if (!allowed.has(ev.origin)) return
      const data = ev.data as { type?: string; token?: string; ef?: string; eexp?: string } | null
      if (!data || data.type !== EMBED_PROOF_MSG) return
      if (String(data.token || '') !== token) return
      const ef = String(data.ef || '').trim()
      const eexp = String(data.eexp || '').trim()
      if (!ef || !eexp) return
      finish({ ef, eexp })
    }
    window.addEventListener('message', onMsg)
    try {
      window.parent.postMessage({ type: EMBED_PROOF_READY, token }, '*')
    } catch {
      /* ignore */
    }
    window.setTimeout(() => finish(null), timeoutMs)
  })
}

async function enforceEmbedPolicy(originsRaw?: string) {
  embedBlocked.value = ''
  if (window.top === window.self) return
  const params = new URLSearchParams(window.location.search)
  const embedded = params.get('embedded') === '1'
  const pathToken = (window.location.pathname.split('/').filter(Boolean).pop() || '').trim()
  // 经 API HTML 壳嵌入：同域可读父路径；跨域只接受壳源 postMessage 的 proof（不认 URL 参数，防抄壳 HTML）。
  if (embedded) {
    try {
      const parentPath = window.parent.location.pathname || ''
      if (
        window.parent.location.origin === window.location.origin &&
        FRAME_SHELL_PATH.test(parentPath)
      ) {
        return
      }
    } catch {
      /* 跨域父页读不到 location */
    }
    const fromShell = await waitEmbedProofFromShell(pathToken)
    if (fromShell && (await verifyEmbedProof(pathToken, fromShell.ef, fromShell.eexp))) return
    // embedded=1 但无壳源 proof：不走 URL ef 旁路，也不走「白名单父源」旁路。
    embedBlocked.value = '嵌入凭证无效或已过期，请通过官方嵌入代码打开。'
    return
  }
  const allowed = String(originsRaw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!allowed.length) {
    embedBlocked.value = '此分享未允许嵌入第三方页面。'
    return
  }
  let parentOrigin = ''
  try {
    if (document.referrer) parentOrigin = new URL(document.referrer).origin
  } catch {
    parentOrigin = ''
  }
  if (!parentOrigin || !allowed.includes(parentOrigin)) {
    embedBlocked.value = '当前嵌入来源不在白名单内。'
  }
}

/** Stage 2 切片（条 56）：已登录成员打开分享页时，对「行已剥离」的关联表块尝试按权限实时取数。 */
async function hydrateHiddenDatabaseBlocks(root: HTMLElement | null) {
  if (!root) return
  const auth = useAuthStore()
  if (!auth.token) return
  const projectId = String(doc.value?.projectId || '')
  if (!projectId) return
  const blocks = root.querySelectorAll<HTMLElement>(
    "[data-type='database-block'][data-rows-hidden='1'][data-sheet-node-id]",
  )
  for (const el of blocks) {
    const nodeId = (el.getAttribute('data-sheet-node-id') || '').trim()
    if (!nodeId) continue
    try {
      const row = await getNodeDataScoped(projectId, nodeId)
      applyHydratedSheetToBlock(el, row?.data)
    } catch {
      el.dataset.liveHydrated = 'denied'
      /* 无权或未关联 Base：保持剥行占位 */
    }
  }
}

</script>

<template>
  <div class="share-view">
    <div v-if="loading" class="share-view__state"><AppLoading /></div>

    <div v-else-if="embedBlocked" class="share-view__state"><p>{{ embedBlocked }}</p></div>

    <div v-else-if="needsPassword && !hasContent" class="share-view__state">
      <p>该分享需要访问口令。</p>
      <div class="share-view__unlock">
        <el-input
          v-model="password"
          type="password"
          placeholder="请输入口令"
          style="width: 240px"
          @keyup.enter="unlock"
        />
        <el-button type="primary" @click="unlock">解锁</el-button>
      </div>
    </div>

    <div v-else-if="error" class="share-view__state share-view__state--error">
      <p class="share-view__state-title">{{ expiredTitle }}</p>
      <p class="share-view__state-hint">{{ error }}</p>
    </div>

    <article v-else class="share-view__doc" :class="{ 'share-view__doc--no-export': exportsBlocked }">
      <header class="share-view__head">
        <h1>{{ doc?.title || '未命名文档' }}</h1>
        <el-tag size="small" type="info">{{ role }}</el-tag>
        <el-tag v-if="!allowCopy" size="small" type="warning">禁止复制</el-tag>
        <el-tag v-if="exportsBlocked" size="small" type="danger">仅在线查看</el-tag>
        <el-tag v-else-if="allowedExports.length" size="small" type="info">
          可导出 {{ allowedExports.join(' / ') }}
        </el-tag>
        <el-dropdown v-if="exportFormats.length" trigger="click" @command="onExport">
          <el-button size="small" :loading="!!exporting">
            导出 {{ exporting ? shareExportLabel(exporting as ShareExportFormat) : '' }}
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                v-for="item in exportFormats"
                :key="item"
                :command="item"
              >
                {{ shareExportLabel(item) }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button v-if="canEdit" size="small" @click="editing = !editing">
          {{ editing ? '预览' : '编辑' }}
        </el-button>
        <el-button v-if="editing" size="small" type="primary" :loading="saving" @click="saveContent">
          保存
        </el-button>
      </header>

      <div v-if="kind === 'canvas' && doc?.canvas" class="share-view__canvas">
        <SharedCanvasView :template-id="doc.canvas.templateId" :data="doc.canvas.data" />
      </div>
      <div v-else-if="kind === 'mindmap'" class="share-view__structured">
        <MindmapPreview :data="doc?.data ?? null" :storage-key="String(route.params.token || '')" />
      </div>
      <div v-else-if="kind === 'sheet'" class="share-view__structured">
        <SheetPreview :data="doc?.data ?? null" :storage-key="String(route.params.token || '')" />
      </div>
      <div v-if="editing" class="share-view__editor">
        <el-input
          v-model="editHtml"
          type="textarea"
          :rows="24"
          placeholder="直接编辑正文 HTML"
        />
      </div>
      <div
        v-else-if="kind === 'doc'"
        ref="contentRef"
        class="rte-doc-surface share-view__content"
        v-html="safeHtml"
      ></div>

      <section v-if="canComment" class="share-view__comments">
        <h3>评论</h3>
        <div class="share-view__comment-form">
          <el-input v-model="commentText" type="textarea" :rows="3" placeholder="写下你的看法…" />
          <el-button type="primary" size="small" @click="submitComment">发表评论</el-button>
        </div>
        <ul v-if="comments.length" class="share-view__comment-list">
          <li v-for="item in comments" :key="item.id">
            <div class="share-view__comment-content">{{ item.content }}</div>
            <div class="share-view__comment-time">{{ formatDateTime(item.createdAt) }}</div>
          </li>
        </ul>
      </section>

      <div v-if="!allowCopy" class="share-view__watermark" aria-hidden="true">{{ watermark }}</div>
    </article>
  </div>
</template>

<style scoped>
.share-view {
  min-height: 100vh;
  background: transparent;
  padding: 32px 16px;
}
.share-view__state {
  text-align: center;
  color: var(--mm-muted, #86909c);
  padding-top: 80px;
}
.share-view__state--error {
  color: #f53f3f;
}
.share-view__state-title {
  margin: 0 0 6px;
  font-size: 16px;
  font-weight: 600;
  color: var(--mm-text, #1d2129);
}
.share-view__state-hint {
  margin: 0;
}
.share-view__unlock {
  display: flex;
  gap: 8px;
  justify-content: center;
  margin-top: 12px;
}
.share-view__doc {
  position: relative;
  max-width: 860px;
  margin: 0 auto;
  background: var(--glass-bg, rgba(255, 255, 255, 0.5));
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.7));
  border-radius: 14px;
  padding: 28px 36px;
  box-shadow: var(--glass-shadow, 0 18px 48px rgba(15, 23, 42, 0.14));
  overflow: hidden;
}
.share-view__head {
  display: flex;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  padding-bottom: 12px;
  margin-bottom: 16px;
}
.share-view__head h1 {
  font-size: 20px;
  margin: 0;
  flex: 1;
}
.share-view__content {
  font-size: 14px;
  line-height: 1.8;
}
/* 服务端已剥掉内嵌表格的行数据（禁止复制），这里给出明确占位，别让读者以为表格是空的。 */
.share-view__content :deep([data-type='database-block'][data-rows-hidden='1']) {
  display: block;
  padding: 12px 16px;
  border: 1px dashed var(--mm-border, #e5e6eb);
  border-radius: 12px;
  background: rgba(15, 23, 42, 0.02);
  color: var(--mm-muted, #86909c);
  font-size: 13px;
  line-height: 1.6;
}
.share-view__content :deep([data-type='database-block'][data-rows-hidden='1'])::after {
  content: '内嵌表格数据未随分享提供（该分享已禁止复制）。';
}
.share-view__content :deep(.rte-database-block__live-table-wrap) {
  margin-top: 8px;
  overflow: auto;
  max-width: 100%;
}
.share-view__content :deep(.rte-database-block__live-table) {
  border-collapse: collapse;
  width: 100%;
  font-size: 13px;
}
.share-view__content :deep(.rte-database-block__live-table th),
.share-view__content :deep(.rte-database-block__live-table td) {
  border: 1px solid var(--mm-border, #e5e6eb);
  padding: 6px 10px;
  text-align: left;
}
.share-view__content :deep(.rte-database-block[data-live-hydrated='1']) {
  display: block;
  padding: 12px 16px;
  border: 1px solid var(--mm-border, #e5e6eb);
  border-radius: 12px;
}

.share-view__editor {
  display: block;
}
.share-view__comments {
  margin-top: 24px;
  border-top: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  padding-top: 16px;
}
.share-view__comments h3 {
  font-size: 14px;
  margin: 0 0 8px;
}
.share-view__comment-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-end;
}
.share-view__comment-list {
  list-style: none;
  margin: 12px 0 0;
  padding: 0;
}
.share-view__comment-list li {
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.7));
  background: rgba(255, 255, 255, 0.42);
  border-radius: 6px;
  padding: 8px 10px;
  margin-bottom: 8px;
}
.share-view__comment-content {
  font-size: 13px;
}
.share-view__comment-time {
  font-size: 11px;
  color: var(--mm-muted, #86909c);
  margin-top: 4px;
}
.share-view__watermark {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  pointer-events: none;
  font-size: 28px;
  color: rgb(0 0 0 / 6%);
  transform: rotate(-20deg);
  white-space: nowrap;
}

/**
 * 禁止导出的分享：打印时把正文藏掉。
 *
 * 打印 / 另存是访客拿到内容最直接的两条路径，
 * 只在页面上提示没有意义，样式层必须真的不输出正文。
 */
@media print {
  .share-view__doc--no-export .share-view__content,
  .share-view__doc--no-export .share-view__canvas,
  .share-view__doc--no-export .share-view__structured {
    display: none !important;
  }
}
</style>

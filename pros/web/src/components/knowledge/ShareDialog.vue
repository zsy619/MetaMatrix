<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { shareRoleLabel } from '../../utils/kbRoleLabels'
import { Clock, CopyDocument, Delete, Link, QuestionFilled } from '@element-plus/icons-vue'
import {
  createNodeShare,
  listNodeShares,
  listShares,
  revokeNodeShare,
  revokeShare,
  updateNodeShareEmbedOrigins,
  updateNodeSharePassword,
  updateShareEmbedOrigins,
  updateSharePassword,
  setNodeShareAllowList,
  type KnowledgeShare,
} from '../../api/knowledge'
import { setShareAllowList } from '../../api/knowledge_v5'
import { listSpaceMembers, type SpaceMember } from '../../api/knowledge_v6'
import {
  SHARE_EXPORT_FORMATS,
  createShareWithExportPolicy,
  updateShareExportPolicy,
} from '../../api/shareExportPolicy'
import type { ShareExportFormat } from '../../api/shareExportPolicy'
import { formatDateTime } from '../../utils/formatDate'
import {
  MIN_SHARE_PASSWORD_LENGTH,
  SHARE_PASSWORD_STRENGTH_LABELS,
  scoreSharePassword,
  sharePasswordHint,
  validateSharePassword,
} from '../../utils/sharePassword'

const props = defineProps<{
  visible: boolean
  /** 文档分享目标（富文本文档与画布文档）。 */
  documentId?: string
  /** 节点分享目标（思维导图 / 多维表格）。 */
  projectId?: string
  nodeId?: string
  /** 内容类型：doc | canvas | mindmap | sheet。 */
  kind?: string
}>()
const emit = defineEmits<{ close: [] }>()

const shares = ref<KnowledgeShare[]>([])
/** 权限：只读 / 可编辑。评论由「允许评论」单独控制，两者正交。 */
const role = ref<'view' | 'edit'>('view')
/** 是否允许访客评论（分享页出现评论框）。 */
const allowComment = ref(false)
/** 有效期：留空表示永久有效。 */
const expiresAt = ref('')
/** 访问口令：留空表示无需口令。 */
const password = ref('')
/** 口令强度档位（0~3）与提示文案：只提示，不参与校验。 */
const passwordStrength = computed(() => scoreSharePassword(password.value))
const passwordHint = computed(() => sharePasswordHint(password.value))
/** 是否允许复制正文（分享页禁用复制与导出）。 */
const allowCopy = ref(true)
const maxViews = ref(0)
const passwordFailLimit = ref(5)
/** 可见性三档：互联网 / 组织内 / 指定人。 */
const shareScope = ref<'internet' | 'org' | 'users'>('internet')
const scopeAllowUsers = ref('')
/**
 * 访客可用的导出格式白名单。
 *
 * 空数组 = 不额外限制（存量分享保持原行为）；
 * 「禁止导出」勾上后一个格式都不给，只允许在线查看。
 */
const allowedExports = ref<ShareExportFormat[]>([])
const forbidExport = ref(false)
/** 导出格式多选框的可选项。 */
const exportOptions = computed(() =>
  SHARE_EXPORT_FORMATS.map((item) => ({ ...item, disabled: forbidExport.value })),
)

/** 分享记录上的导出策略（服务端字段 allowed_exports，空串 = 不限制）。 */
function exportPolicyOf(share: KnowledgeShare): string {
  const raw = (share as KnowledgeShare & { allowedExports?: string }).allowedExports ?? ''
  return raw.trim()
}

/** 分享记录上已勾选的导出格式（none 视为空数组）。 */
function exportFormatsOf(share: KnowledgeShare): string[] {
  const raw = exportPolicyOf(share)
  if (!raw || raw === 'none') return []
  return raw.split(',').map((item) => item.trim()).filter(Boolean)
}

/**
 * 勾选 / 取消一个导出格式。
 *
 * 不使用 el-checkbox-group：element-plus 2.14 里 CheckboxGroup 已并入 checkbox 模块，
 * 自动导入解析出来的 element-plus/es/components/checkbox-group/index 路径不存在，
 * 会直接把整页编译打挂。这里用单个 el-checkbox + 受控 model-value 自己管勾选状态。
 */
function toggleExportFormat(formats: string[], value: string, checked: boolean): string[] {
  const next = new Set(formats)
  if (checked) next.add(value)
  else next.delete(value)
  return [...next]
}

/** 创建表单里的勾选。 */
function toggleCreateExport(value: string, checked: boolean) {
  allowedExports.value = toggleExportFormat(
    allowedExports.value as string[],
    value,
    checked,
  ) as ShareExportFormat[]
}

/** 已有分享的勾选。 */
function toggleShareExport(share: KnowledgeShare, value: string, checked: boolean) {
  const next = toggleExportFormat(exportFormatsOf(share), value, checked)
  void saveExportPolicy(share, next)
}

/** 把导出策略显示成中文标签。 */
function exportLabelOf(raw: string): string {
  const wanted = raw.split(',').map((item) => item.trim()).filter(Boolean)
  return SHARE_EXPORT_FORMATS.filter((item) => wanted.includes(item.value))
    .map((item) => item.label)
    .join(' / ')
}

/**
 * 保存某条分享的导出策略。
 *
 * forbid=true 时下发 none（一个格式都不允许）；否则下发勾选的格式，
 * 空数组表示不额外限制。
 */
async function saveExportPolicy(share: KnowledgeShare, formats: string[], forbid = false) {
  if (!props.documentId) {
    ElMessage.info('节点分享暂不支持导出策略')
    return
  }
  const payload = forbid
    ? (['none'] as unknown as ShareExportFormat[])
    : (formats as ShareExportFormat[])
  try {
    await updateShareExportPolicy(props.documentId, share.id, payload)
    ElMessage.success(forbid ? '已禁止该链接导出' : '导出策略已保存')
    await load()
  } catch {
    ElMessage.error('导出策略保存失败')
  }
}
const loading = ref(false)
const members = ref<SpaceMember[]>([])
const busy = ref(false)
/** 二维码（076）：扫码在手机上打开分享页。 */
const qrOf = ref<Record<string, string>>({})
/** 白名单输入（071）。 */
const embedInput = ref<Record<string, string>>({})
const allowInput = ref<Record<string, string>>({})

const roleLabel: Record<string, string> = { view: shareRoleLabel('view'), comment: shareRoleLabel('comment'), edit: shareRoleLabel('edit') }

/** 分享目标：节点分享走节点接口，文档分享走文档接口。 */
const isNodeShare = computed(() => Boolean(props.nodeId && props.projectId))
/** 分享页只有富文本文档能在线回写正文。 */
const canEdit = computed(() => (props.kind ?? 'doc') === 'doc')
/** 画布有文档正文，可以评论；导图与表格没有评论落地。 */
const canComment = computed(() => canEdit.value || (props.kind ?? 'doc') === 'canvas')

/** 最终落到服务端的角色：可编辑 > 可评论 > 只读。 */
const effectiveRole = computed<'view' | 'comment' | 'edit'>(() => {
  if (canEdit.value && role.value === 'edit') return 'edit'
  if (canComment.value && allowComment.value) return 'comment'
  return 'view'
})

function allowIds(shareId: string): string[] {
  return (allowInput.value[shareId] || '')
    .split(/[,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function setAllowIds(shareId: string, ids: string[]) {
  allowInput.value[shareId] = ids.join(',')
}

async function loadMembers() {
  if (!props.projectId) {
    members.value = []
    return
  }
  try {
    members.value = await listSpaceMembers(props.projectId)
  } catch {
    members.value = []
  }
}

async function load() {
  if (!props.visible) return
  loading.value = true
  void loadMembers()
  try {
    shares.value = isNodeShare.value
      ? await listNodeShares(props.projectId!, props.nodeId!)
      : await listShares(props.documentId!)
    for (const share of shares.value) {
      allowInput.value[share.id] = share.allowUsers ?? ''
      fillEmbedInput(share)
      void loadQr(share.token)
    }
  } catch {
    ElMessage.error('加载分享链接失败')
  } finally {
    loading.value = false
  }
}

function linkOf(token: string) {
  return `${window.location.origin}/share/${token}`
}

async function copy(token: string) {
  try {
    await navigator.clipboard.writeText(linkOf(token))
    ElMessage.success('链接已复制')
  } catch {
    ElMessage.warning(`复制失败，请手动复制：${linkOf(token)}`)
  }
}

async function loadQr(token: string) {
  if (qrOf.value[token]) return
  try {
    const { default: QRCode } = await import('qrcode')
    qrOf.value[token] = await QRCode.toDataURL(linkOf(token), { width: 160, margin: 1 })
  } catch {
    /* 二维码生成失败不影响分享本身 */
  }
}


function fillEmbedInput(share: KnowledgeShare) {
  embedInput.value[share.id] = embedInput.value[share.id] ?? share.embedOrigins ?? ''
}

async function copyEmbedCode(share: KnowledgeShare) {
  const code = share.embed || ''
  if (!code) return
  try {
    await navigator.clipboard.writeText(code)
    ElMessage.success('已复制 iframe')
  } catch {
    ElMessage.error('复制失败')
  }
}

async function saveEmbedOrigins(share: KnowledgeShare) {
  const raw = (embedInput.value[share.id] ?? share.embedOrigins ?? '').trim()
  try {
    let updated: KnowledgeShare
    if (props.nodeId && props.projectId) {
      updated = await updateNodeShareEmbedOrigins(props.projectId, props.nodeId, share.id, raw)
    } else if (props.documentId) {
      updated = await updateShareEmbedOrigins(props.documentId, share.id, raw)
    } else {
      return
    }
    const idx = shares.value.findIndex((s) => s.id === share.id)
    if (idx >= 0) shares.value[idx] = { ...shares.value[idx], ...updated }
    embedInput.value[share.id] = updated.embedOrigins || ''
    ElMessage.success(updated.embedOrigins ? '嵌入白名单已保存' : '已禁止嵌入')
  } catch {
    ElMessage.error('嵌入白名单保存失败')
  }
}

async function saveAllowList(share: KnowledgeShare) {
  const users = allowInput.value[share.id] ?? share.allowUsers ?? ''
  try {
    if (isNodeShare.value) {
      await setNodeShareAllowList(props.projectId!, props.nodeId!, share.id, users)
    } else {
      await setShareAllowList(props.documentId!, share.id, users)
    }
    ElMessage.success('白名单已保存')
    await load()
  } catch {
    ElMessage.error('白名单保存失败')
  }
}

async function create() {
  busy.value = true
  try {
    const pwd = password.value.trim()
    // 与后端 service 层的 minSharePasswordRunes 保持一致：
    // 太短的口令在按 IP 限流下仍可被爆破，必须在创建前就挡住。
    const pwdError = validateSharePassword(pwd)
    if (pwdError) {
      ElMessage.warning(pwdError)
      return
    }
    if (shareScope.value === 'users' && !scopeAllowUsers.value.trim()) {
      ElMessage.warning('指定人分享请填写用户 ID（逗号分隔）')
      return
    }
    const input = {
      role: effectiveRole.value,
      // 有效期按本地时间选择，这里换算成 UTC 交给服务端，避免时区偏移。
      expiresAt: expiresAt.value ? new Date(expiresAt.value).toISOString() : null,
      password: pwd,
      allowCopy: allowCopy.value,
      scope: shareScope.value,
      allowUsers: shareScope.value === 'users' ? scopeAllowUsers.value.trim() : undefined,
      maxViews: Number(maxViews.value) || 0,
      passwordFailLimit: Number(passwordFailLimit.value) || 0,
    }
    if (isNodeShare.value) {
      await createNodeShare(props.projectId!, props.nodeId!, input)
    } else {
      await createShareWithExportPolicy(props.documentId!, {
        ...input,
        // 「禁止导出」时下发 none；否则下发勾选的格式（空数组 = 不额外限制）。
        allowedExports: forbidExport.value ? (['none'] as unknown as ShareExportFormat[]) : allowedExports.value,
      })
    }
    password.value = ''
    ElMessage.success('分享链接已创建')
    await load()
    // 口令只存摘要，创建后无法再查看，这里一次性回显给创建者。
    if (pwd) {
      await ElMessageBox.alert(`访问口令：${pwd}。口令只保存摘要，请立即复制给访问者。`, '口令已生效', {
        confirmButtonText: '我已复制',
        type: 'info',
      }).catch(() => undefined)
    }
  } catch {
    ElMessage.error('创建分享链接失败')
  } finally {
    busy.value = false
  }
}

async function revoke(share: KnowledgeShare) {
  try {
    if (isNodeShare.value) {
      await revokeNodeShare(props.projectId!, props.nodeId!, share.id)
    } else {
      await revokeShare(props.documentId!, share.id)
    }
    ElMessage.success('已撤销')
    await load()
  } catch {
    ElMessage.error('撤销失败')
  }
}

/**
 * 原地改口令：token 不变、旧口令立刻失效。
 *
 * 之前口令只能创建时给一次，怀疑外泄只能撤销重建（链接全废），
 * 这里补上轮换能力。留空表示清除口令，撤销前再确认一次。
 */
async function changePassword(share: KnowledgeShare) {
  try {
    const { value } = await ElMessageBox.prompt(
      share.hasPassword
        ? '修改后旧口令立刻失效，链接本身不变。留空表示清除口令。'
        : '设置后访问者需输入口令才能打开分享页。留空表示不设口令。',
      share.hasPassword ? '修改访问口令' : '设置访问口令',
      {
        confirmButtonText: '保存',
        cancelButtonText: '取消',
        inputType: 'password',
        inputPlaceholder: `至少 ${MIN_SHARE_PASSWORD_LENGTH} 位，留空表示清除`,
        inputValidator: (raw: string) => validateSharePassword(raw ?? '') ?? true,
      },
    )
    const pwd = (value ?? '').trim()
    if (!pwd && share.hasPassword) {
      await ElMessageBox.confirm(
        '清除口令后，拿到链接的人可以直接打开分享页。确定清除？',
        '清除口令',
        { type: 'warning', confirmButtonText: '清除', cancelButtonText: '取消' },
      )
    }
    if (isNodeShare.value) {
      await updateNodeSharePassword(props.projectId!, props.nodeId!, share.id, pwd)
    } else {
      await updateSharePassword(props.documentId!, share.id, pwd)
    }
    ElMessage.success(pwd ? '口令已更新，旧口令立即失效' : '口令已清除')
    await load()
  } catch (err) {
    // 取消 / 关闭弹窗走 reject，不是失败。
    if (err === 'cancel' || err === 'close') return
    ElMessage.error('口令修改失败')
  }
}

/** 有效期的人话描述。 */
function expiryText(share: KnowledgeShare) {
  if (!share.expiresAt) return '永久有效'
  return `有效期至 ${formatDateTime(share.expiresAt)}`
}

watch(() => props.visible, load)
onMounted(load)
</script>

<template>
  <el-dialog
    :model-value="visible"
    width="860px"
    align-center
    append-to-body
    class="share-dialog"
    @close="emit('close')"
  >
    <template #header>
      <div class="share-dialog__head">
        <span class="share-dialog__title">分享设置</span>
      </div>
    </template>
    <div class="share">
      <div class="share__panel">
        <div class="share__create">
          <el-select v-model="role" class="share__role">
            <el-option label="只读" value="view" />
            <el-option v-if="canEdit" label="可编辑" value="edit" />
          </el-select>
          <el-date-picker
            v-model="expiresAt"
            type="datetime"
            placeholder="有效期"
            value-format="YYYY-MM-DD HH:mm:ss"
            class="share__date"
          >
            <template #prefix>
              <el-icon><Clock /></el-icon>
            </template>
          </el-date-picker>
          <div class="share__pwd-box">
            <el-input
              v-model="password"
              placeholder="访问口令（至少 6 位）"
              maxlength="64"
              class="share__pwd"
            >
              <template #suffix>
                <el-tooltip
                  content="设置后访问者需输入口令才能打开分享页；口令只保存摘要，创建后不可再查看，但可以随时改。"
                  placement="top"
                >
                  <el-icon class="share__info"><QuestionFilled /></el-icon>
                </el-tooltip>
              </template>
            </el-input>
            <div v-if="password.trim()" class="share__strength" :data-level="passwordStrength">
              <span
                v-for="seg in 3"
                :key="seg"
                class="share__strength-seg"
                :class="{ 'is-on': passwordStrength >= seg }"
              />
              <span class="share__strength-text">
                {{ SHARE_PASSWORD_STRENGTH_LABELS[passwordStrength] }}
              </span>
            </div>
            <p v-if="password.trim()" class="share__strength-hint">{{ passwordHint }}</p>
          </div>
          <div class="share__switches">
            <el-checkbox v-model="allowCopy">允许复制</el-checkbox>
            <el-checkbox
              v-if="canComment"
              v-model="allowComment"
              :disabled="role === 'edit'"
            >
              允许评论
            </el-checkbox>
          </div>
          <div class="share__exports">
            <el-checkbox v-model="forbidExport">禁止访客导出（仅在线查看）</el-checkbox>
            <div v-if="!forbidExport" class="share__export-group">
              <el-checkbox
                v-for="item in exportOptions"
                :key="item.value"
                size="small"
                :model-value="allowedExports.includes(item.value)"
                @update:model-value="(v: boolean) => toggleCreateExport(item.value, v)"
              >
                {{ item.label }}
              </el-checkbox>
            </div>
            <p class="share__hint share__hint--inline">
              不勾选表示不额外限制；勾选后访客只能导出这些格式，其余入口会被隐藏并留痕。
            </p>
          </div>
          <el-button type="primary" :loading="busy" @click="create">创建链接</el-button>
        </div>
        <p class="share__hint">
          有效期留空表示永久有效；白名单留空表示公开；口令创建后不可再查看。
          <template v-if="!canEdit">
            {{ canComment ? '画布分享不支持在线编辑正文。' : '思维导图与多维表格分享为只读。' }}
          </template>
        </p>
      </div>
      <div v-if="loading" class="share__empty">加载中…</div>
      <div v-else-if="!shares.length" class="share__empty">
        <el-icon class="share__empty-icon"><Link /></el-icon>
        <span>还没有分享链接。</span>
      </div>
      <template v-else>
        <div class="share__section">
          <span class="share__section-title">已创建的链接</span>
          <span class="share__section-count">{{ shares.length }}</span>
        </div>
        <ul class="share__list">
          <li v-for="share in shares" :key="share.id">
            <div class="share__main">
              <span class="share__link" @click="copy(share.token)">{{ linkOf(share.token) }}</span>
              <el-button
                class="share__link-copy"
                text
                :icon="CopyDocument"
                title="复制链接"
                @click="copy(share.token)"
              />
            </div>
            <div class="share__meta">
              <el-tag size="small" type="info">{{ roleLabel[share.role] }}</el-tag>
              <el-tag v-if="share.hasPassword" size="small" type="warning">有口令</el-tag>
              <el-tag v-if="!share.allowCopy" size="small" type="danger">禁止复制</el-tag>
              <el-tag v-if="exportPolicyOf(share) === 'none'" size="small" type="danger">仅在线查看</el-tag>
              <el-tag v-else-if="exportPolicyOf(share)" size="small" type="info">
                可导出 {{ exportLabelOf(exportPolicyOf(share)) }}
              </el-tag>
              <el-tag v-if="share.allowUsers" size="small" type="success">白名单</el-tag>
              <span class="share__time">{{ expiryText(share) }}</span>
              <span class="share__time">创建于 {{ formatDateTime(share.createdAt) }}</span>
            </div>
            <div class="share__foot">
              <div class="share__allow">
                <span class="share__allow-label">白名单</span>
                <el-select
                  v-if="members.length"
                  :model-value="allowIds(share.id)"
                  multiple
                  filterable
                  collapse-tags
                  size="small"
                  placeholder="从空间成员里选择"
                  style="min-width: 180px"
                  @update:model-value="(ids: string[]) => setAllowIds(share.id, ids)"
                >
                  <el-option
                    v-for="member in members"
                    :key="member.userId"
                    :label="member.name || member.email"
                    :value="member.userId"
                  />
                </el-select>
                <el-input
                  v-else
                  v-model="allowInput[share.id]"
                  size="small"
                  placeholder="用户 ID，逗号分隔（留空表示公开）"
                />
                <el-button size="small" text type="primary" @click="saveAllowList(share)">保存</el-button>
              </div>
              <div class="share__allow">
                <span class="share__allow-label">嵌入域名</span>
                <el-input v-model="embedInput[share.id]" />
                <el-button size="small" text type="primary" @click="saveEmbedOrigins(share)">保存</el-button>
                <el-button v-if="share.embed" size="small" text @click="copyEmbedCode(share)">复制 iframe</el-button>
              </div>
              <div class="share__ops">
                <el-popover placement="bottom" :width="220" trigger="click">
                  <template #reference>
                    <el-button size="small" text type="primary">导出策略</el-button>
                  </template>
                  <div class="share__export">
                    <p class="share__export-title">访客可用的导出格式</p>
                    <div class="share__export-group">
                      <el-checkbox
                        v-for="item in SHARE_EXPORT_FORMATS"
                        :key="item.value"
                        size="small"
                        :model-value="exportFormatsOf(share).includes(item.value)"
                        @update:model-value="(v: boolean) => toggleShareExport(share, item.value, v)"
                      >
                        {{ item.label }}
                      </el-checkbox>
                    </div>
                    <el-button
                      size="small"
                      text
                      type="danger"
                      @click="saveExportPolicy(share, [], true)"
                    >
                      禁止一切导出
                    </el-button>
                    <el-button
                      size="small"
                      text
                      @click="saveExportPolicy(share, [], false)"
                    >
                      恢复不限
                    </el-button>
                  </div>
                </el-popover>
                <el-popover placement="bottom" :width="180" trigger="hover">
                  <template #reference>
                    <el-button link type="primary">二维码</el-button>
                  </template>
                  <img v-if="qrOf[share.token]" :src="qrOf[share.token]" class="share__qr" alt="分享二维码" />
                  <span v-else class="share__qr-empty">二维码生成中…</span>
                </el-popover>
                <el-button link type="primary" @click="changePassword(share)">
                  {{ share.hasPassword ? '改口令' : '设口令' }}
                </el-button>
                <el-button link type="primary" @click="copy(share.token)">复制链接</el-button>
                <el-button link type="danger" :icon="Delete" @click="revoke(share)">撤销</el-button>
              </div>
            </div>
        </li>
        </ul>
      </template>
    </div>
  </el-dialog>
</template>

<style scoped>
.share-dialog__head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.share-dialog__bar {
  width: 4px;
  height: 16px;
  border-radius: 2px;
  background: var(--ent-primary, #1a73e8);
}
.share-dialog__title {
  font-size: 16px;
  font-weight: 600;
  color: var(--ent-text, #1f2733);
}
.share__create {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.share__panel {
  padding: 14px 16px 12px;
  margin-bottom: 18px;
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: var(--tg-radius-md, 12px);
  background: var(--tg-surface, #ffffff);
  box-shadow: var(--tg-shadow-1, 0 1px 2px rgba(15, 23, 42, 0.06));
}
.share__hint {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--ent-text-3, #8a94a3);
}
.share__switches {
  display: flex;
  align-items: center;
  gap: 14px;
  color: #3390ec;
}
/* Telegram 风格控件：10px 圆角输入 + 浅灰底，主按钮为品牌蓝药丸 */
.share__create :deep(.el-input__wrapper),
.share__create :deep(.el-select__wrapper) {
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.05);
  box-shadow: none;
}
.share__create :deep(.el-input__wrapper.is-focus),
.share__create :deep(.el-select__wrapper.is-focused) {
  box-shadow: 0 0 0 2px rgba(51, 144, 236, 0.16);
}
.share__create :deep(.el-input__inner),
.share__create :deep(.el-select__placeholder) {
  font-size: 13px;
}
.share__create :deep(.el-button--primary) {
  height: 32px;
  padding: 0 18px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  color: #fff;
  background: linear-gradient(135deg, #3d9bec, #2f86e0);
  border-color: transparent;
  box-shadow: 0 4px 12px rgba(51, 144, 236, 0.32);
  transition: transform 0.16s ease, box-shadow 0.16s ease;
}
.share__create :deep(.el-button--primary:hover) {
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(51, 144, 236, 0.42);
}
/* Element Plus 给复选框留了 30px 右间距，这里按组内间距重排。 */
.share__switches :deep(.el-checkbox) {
  margin-right: 0;
}

/* 导出策略区：与上面的开关区同层级，靠一条发丝线分区。 */
.share__exports {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--tg-border, #e5e6eb);
  border-radius: 12px;
}
.share__export-group {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
}
.share__hint--inline {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
}
.share__export {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.share__export-title {
  margin: 0 0 2px;
  font-size: 12px;
  color: var(--tg-text-secondary, #86909c);
}
.share__role {
  width: 104px;
}
.share__date {
  width: 172px;
}
.share__pwd {
  width: 150px;
}
.share__pwd-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.share__strength {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 150px;
}
.share__strength-seg {
  flex: 1;
  height: 3px;
  border-radius: 2px;
  background: var(--tg-surface-3, #ececf1);
  transition: background var(--tg-dur, 160ms) var(--tg-ease, ease);
}
.share__strength[data-level='0'] .share__strength-seg.is-on,
.share__strength[data-level='1'] .share__strength-seg.is-on {
  background: var(--tg-red, #e53935);
}
.share__strength[data-level='2'] .share__strength-seg.is-on {
  background: var(--tg-yellow, #f7bc2f);
}
.share__strength[data-level='3'] .share__strength-seg.is-on {
  background: var(--tg-green, #4fae4e);
}
.share__strength-text {
  flex-shrink: 0;
  font-size: 11px;
  line-height: 1;
  color: var(--tg-text-2, #707579);
}
.share__strength-hint {
  margin: 0;
  width: 220px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--tg-text-3, #8e8e8e);
}
.share__info {
  color: var(--ent-text-3, #8a94a3);
  cursor: help;
}
.share__section {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.share__section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ent-text, #1f2733);
}
.share__section-count {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--ent-primary-soft, #eaf1fe);
  color: var(--ent-primary-strong, #1758b8);
  font-size: 12px;
  line-height: 18px;
  text-align: center;
}
.share__list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 340px;
  overflow: auto;
}
.share__list li {
  border: 1px solid var(--ent-border, #e6e9ef);
  border-radius: var(--ent-radius-md, 12px);
  padding: 12px 14px 10px;
  margin-bottom: 8px;
  background: var(--ent-surface, #fff);
}
.share__main {
  display: flex;
  align-items: center;
  gap: 4px;
}
.share__foot {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
}
.share__meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--ent-text-3, #8a94a3);
}
.share__link {
  font-size: 13px;
  font-weight: 500;
  word-break: break-all;
  color: var(--ent-primary, #1a73e8);
  cursor: pointer;
}
.share__link-copy {
  color: var(--ent-text-3, #8a94a3);
}
.share__ops {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-left: auto;
  flex-shrink: 0;
}
.share__allow {
  display: flex;
  gap: 8px;
  align-items: center;
  flex: 1;
  min-width: 0;
}
.share__allow-label {
  font-size: 12px;
  color: var(--ent-text-3, #8a94a3);
  flex-shrink: 0;
}
.share__qr {
  width: 72px;
  height: 72px;
  border: 1px solid var(--ent-border, #e6e9ef);
  border-radius: 4px;
}
.share__qr-empty {
  display: block;
  padding: 20px 0;
  text-align: center;
  font-size: 12px;
  color: var(--ent-text-3, #8a94a3);
}
.share__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 40px 0;
  text-align: center;
  color: var(--ent-text-3, #8a94a3);
  font-size: 13px;
}
.share__empty-icon {
  font-size: 28px;
  color: var(--ent-border-strong, #d7dce5);
}
</style>

<!-- 弹窗被 teleport 到 body，容器样式不进 scoped 作用域。 -->
<style>
.el-dialog.share-dialog {
  padding: 0;
  border-radius: var(--ent-radius-lg, 16px);
  box-shadow: var(--ent-shadow-lg, 0 14px 36px rgba(15, 23, 42, 0.12));
}
.el-dialog.share-dialog .el-dialog__header {
  display: flex;
  align-items: center;
  padding: 20px 24px 16px;
  margin: 0;
  border-bottom: 1px solid var(--ent-border, #e6e9ef);
}
.el-dialog.share-dialog .el-dialog__headerbtn {
  position: static;
  width: 32px;
  height: 32px;
  margin-left: auto;
}
.el-dialog.share-dialog .el-dialog__body {
  padding: 20px 24px 24px;
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { actReview, getDocPolicy, putDocPolicy, type DocPolicy } from '../../api/knowledgeExpand'
import { listSpaceMembers, type SpaceMember } from '../../api/knowledge_v6'
import { ApiError } from '../../api/http'
import { friendlyApiMessage } from '../../utils/apiMessage'
import {
  ARCHIVE_VS_PUBLISH_NOTE,
  RETRACT_PUBLISH_HINT,
  RETRACT_PUBLISH_LABEL,
  RETRACT_PUBLISH_SUCCESS,
  reviewActionLabel,
} from '../../utils/kbArchiveVsPublish'

const props = defineProps<{
  visible: boolean
  projectId: string
  documentId: string
}>()

const emit = defineEmits<{
  close: []
  /** 策略变了：父级要同步 policyFrozen 等派生状态。 */
  changed: [policy: DocPolicy]
}>()

const CLASSIFICATIONS = [
  { value: 'public', label: '公开', hint: '可以对外分享' },
  { value: 'internal', label: '内部', hint: '只能分享给空间成员' },
  { value: 'secret', label: '机密', hint: '不能分享，也不能导出' },
] as const

const STAGES = [
  { value: 'draft', label: '草稿' },
  { value: 'write', label: '撰写' },
  { value: 'review', label: '评审中' },
  { value: 'approve', label: '已通过' },
  { value: 'published', label: '已发布' },
  { value: 'retracted', label: '已撤回' },
  // 说明：归档=目录侧收起；撤回=发布策略回退，二者不同。
] as const

/** 与服务端 AdvanceReview 的合法流转一一对应。 */
const REVIEW_ACTIONS: Record<string, { action: string; label: string }[]> = {
  draft: [{ action: 'submit', label: '提交评审' }],
  write: [{ action: 'submit', label: '提交评审' }],
  review: [
    { action: 'approve', label: '通过' },
    { action: 'back', label: '退回撰写' },
  ],
  approve: [
    { action: 'publish', label: '发布' },
    { action: 'back', label: '退回撰写' },
  ],
  published: [{ action: 'retract', label: RETRACT_PUBLISH_LABEL }],
  retracted: [{ action: 'back', label: '退回撰写' }],
}

const loading = ref(false)
const saving = ref(false)
const acting = ref('')
const members = ref<SpaceMember[]>([])
const form = ref<DocPolicy>({
  classification: 'public',
  frozen: false,
  legalHold: false,
  retentionDays: 0,
  reviewStage: 'draft',
  minorEdit: false,
  tags: '',
  publishAt: null,
  ownerId: null,
})

const stageLabel = computed(() => STAGES.find((s) => s.value === form.value.reviewStage)?.label ?? form.value.reviewStage)
const actions = computed(() => REVIEW_ACTIONS[form.value.reviewStage] ?? [])
const classHint = computed(
  () => CLASSIFICATIONS.find((item) => item.value === form.value.classification)?.hint ?? '',
)
const retentionHint = computed(() => {
  const days = Number(form.value.retentionDays) || 0
  if (days <= 0) return '不启用保留期'
  return `最后一次更新 ${days} 天后进入到期清单`
})
const ownerMissing = computed(() => form.value.ownerId != null && form.value.ownerId !== '' && !members.value.some((m) => m.userId === form.value.ownerId))

/** 发布要求责任人与标签都已填：提前说清楚，而不是等 409。 */
const publishBlocked = computed(
  () => form.value.reviewStage === 'approve' && (!form.value.ownerId || !form.value.tags.trim()),
)

function pad(n: number) {
  return String(n).padStart(2, '0')
}

/** 服务端存的是 UTC。选择器按本机时间显示，避免把本地钟点标成 Z。 */
function toLocalPicker(iso: string | null | undefined) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function fromLocalPicker(local: string | null | undefined) {
  const text = (local ?? '').trim()
  if (!text) return null
  const date = new Date(text.replace(' ', 'T'))
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

const publishLocal = computed({
  get: () => toLocalPicker(form.value.publishAt),
  set: (value: string | null) => {
    form.value.publishAt = fromLocalPicker(value)
  },
})

function applyPolicy(policy: DocPolicy) {
  form.value = {
    classification: policy.classification || 'public',
    frozen: !!policy.frozen,
    legalHold: !!policy.legalHold,
    retentionDays: Number(policy.retentionDays) || 0,
    reviewStage: policy.reviewStage || 'draft',
    minorEdit: !!policy.minorEdit,
    tags: policy.tags ?? '',
    publishAt: policy.publishAt ?? null,
    ownerId: policy.ownerId ?? null,
  }
}

async function load() {
  if (!props.visible || !props.projectId || !props.documentId) return
  loading.value = true
  try {
    const [policy, list] = await Promise.all([
      getDocPolicy(props.projectId, props.documentId),
      listSpaceMembers(props.projectId).catch(() => [] as SpaceMember[]),
    ])
    applyPolicy(policy)
    members.value = list
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '读取治理策略失败'))
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.visible, props.documentId] as const,
  ([visible]) => {
    if (visible) load()
  },
  { immediate: true },
)

function policyBody(): Partial<DocPolicy> {
  return {
    classification: form.value.classification,
    frozen: form.value.frozen,
    legalHold: form.value.legalHold,
    retentionDays: Math.max(0, Math.min(3650, Number(form.value.retentionDays) || 0)),
    reviewStage: form.value.reviewStage,
    minorEdit: form.value.minorEdit,
    tags: form.value.tags.trim(),
    publishAt: form.value.publishAt || null,
    ownerId: form.value.ownerId || null,
  }
}

/**
 * 先对齐服务端阶段再保存。
 *
 * 保存接口会把 reviewStage 原样写回去。面板打开后如果别人推进了评审，
 * 直接保存会把阶段退回去。评审动作也必须先落库：ActReview 读的是库里的
 * 责任人和标签，只填在表单里就点发布，服务端仍然认为是空的。
 */
async function save(silent = false): Promise<DocPolicy | null> {
  if (saving.value) return null
  saving.value = true
  try {
    const latest = await getDocPolicy(props.projectId, props.documentId)
    if (latest.reviewStage && latest.reviewStage !== form.value.reviewStage) {
      form.value.reviewStage = latest.reviewStage
      ElMessage.info('评审阶段已在别处更新，这次按新阶段保存')
    }
    const saved = await putDocPolicy(props.projectId, props.documentId, policyBody())
    applyPolicy(saved)
    emit('changed', saved)
    if (!silent) ElMessage.success('治理策略已保存')
    return saved
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '保存治理策略失败'))
    return null
  } finally {
    saving.value = false
  }
}

async function run(action: string) {
  if (acting.value || saving.value) return
  acting.value = action
  try {
    const saved = await save(true)
    if (!saved) return
    const next = await actReview(props.projectId, props.documentId, action)
    applyPolicy(next)
    emit('changed', next)
    ElMessage.success(action === 'retract' ? RETRACT_PUBLISH_SUCCESS : '评审阶段已推进')
  } catch (err) {
    if (err instanceof ApiError && err.code === 'review_blocked') {
      ElMessage.warning(action === 'publish' ? '发布被拦下：先填好责任人和标签并保存' : '当前阶段不允许这个动作')
    } else {
      ElMessage.error(friendlyApiMessage(err, '评审动作失败'))
    }
  } finally {
    acting.value = ''
  }
}
</script>

<template>
  <el-dialog
    :model-value="visible"
    width="520px"
    align-center
    append-to-body
    class="doc-policy-dialog"
    @close="emit('close')"
  >
    <template #header>
      <div class="doc-policy__head">
        <span class="doc-policy__title">治理策略</span>
        <span class="doc-policy__stage" :data-stage="form.reviewStage">{{ stageLabel }}</span>
      </div>
    </template>

    <div v-loading="loading" class="doc-policy">
      <div class="doc-policy__field">
        <span class="doc-policy__label">密级</span>
        <div class="doc-policy__seg" role="radiogroup" aria-label="密级">
          <button
            v-for="item in CLASSIFICATIONS"
            :key="item.value"
            type="button"
            role="radio"
            class="doc-policy__seg-item"
            :class="{ 'is-active': form.classification === item.value }"
            :aria-checked="form.classification === item.value"
            @click="form.classification = item.value"
          >
            {{ item.label }}
          </button>
        </div>
        <span class="doc-policy__hint" :class="{ 'is-warn': form.classification === 'secret' }">{{ classHint }}</span>
      </div>

      <div class="doc-policy__row">
        <label class="doc-policy__switch">
          <el-switch v-model="form.frozen" />
          <span>
            冻结文档
            <small>冻结后正文保存会被拒绝，策略本身仍可改</small>
          </span>
        </label>
      </div>

      <div class="doc-policy__row">
        <label class="doc-policy__switch">
          <el-switch v-model="form.legalHold" />
          <span>
            法律保留
            <small>开启后禁止彻底删除（purge），用于合规留存</small>
          </span>
        </label>
      </div>

      <div class="doc-policy__row">
        <label class="doc-policy__switch">
          <el-switch v-model="form.minorEdit" />
          <span>
            允许小改动
            <small>发布后仍可做不改变结论的修订。</small>
          </span>
        </label>
      </div>

      <div class="doc-policy__field">
        <span class="doc-policy__label">保留天数</span>
        <div class="doc-policy__inline">
          <el-input-number
            v-model="form.retentionDays"
            :min="0"
            :max="3650"
            :step="30"
            controls-position="right"
          />
          <span class="doc-policy__hint">{{ retentionHint }}</span>
        </div>
      </div>

      <div class="doc-policy__field">
        <span class="doc-policy__label">责任人</span>
        <el-select v-model="form.ownerId" clearable placeholder="未指定" class="doc-policy__control">
          <el-option
            v-if="ownerMissing"
            :label="`${form.ownerId}（已不在空间）`"
            :value="form.ownerId || ''"
          />
          <el-option
            v-for="m in members"
            :key="m.userId"
            :label="m.name || m.email"
            :value="m.userId"
          />
        </el-select>
      </div>

      <div class="doc-policy__field">
        <span class="doc-policy__label">标签</span>
        <el-input v-model="form.tags" maxlength="255" placeholder="逗号分隔，发布前必填" />
      </div>

      <div class="doc-policy__field">
        <span class="doc-policy__label">定时发布</span>
        <el-date-picker
          v-model="publishLocal"
          type="datetime"
          value-format="YYYY-MM-DD HH:mm:ss"
          placeholder="留空表示立即可见"
          class="doc-policy__control"
        />
        <span class="doc-policy__hint">按本机时间选择，保存时换成 UTC</span>
      </div>

      <div class="doc-policy__callout" role="note">
        <strong>归档 ≠ 撤回发布</strong>
        <p>{{ ARCHIVE_VS_PUBLISH_NOTE }}</p>
      </div>

      <div v-if="actions.length" class="doc-policy__actions">
        <span class="doc-policy__label">评审流转</span>
        <div class="doc-policy__action-row">
          <el-button
            v-for="item in actions"
            :key="item.action"
            size="small"
            :type="item.action === 'back' ? 'default' : item.action === 'retract' ? 'warning' : 'primary'"
            :loading="acting === item.action"
            :disabled="saving || (item.action === 'publish' && publishBlocked)"
            @click="run(item.action)"
          >
            {{ reviewActionLabel(item.action, item.label) }}
          </el-button>
          <span v-if="publishBlocked" class="doc-policy__hint is-warn">发布前要先填责任人和标签</span>
        </div>
        <p v-if="form.reviewStage === 'published'" class="doc-policy__hint">{{ RETRACT_PUBLISH_HINT }}</p>
      </div>
    </div>

    <template #footer>
      <el-button @click="emit('close')">关闭</el-button>
      <el-button type="primary" :loading="saving" :disabled="acting !== ''" @click="save(false)">保存策略</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.doc-policy__callout {
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--el-color-warning-light-9, #fdf6ec);
  border: 1px solid var(--el-color-warning-light-5, #f5dab1);
  color: var(--el-text-color-regular, #606266);
  font-size: 12px;
  line-height: 1.5;
}
.doc-policy__callout strong {
  display: block;
  margin-bottom: 4px;
  color: var(--el-color-warning-dark-2, #b88230);
}
.doc-policy__callout p {
  margin: 0;
}
.doc-policy {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.doc-policy__head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.doc-policy__title {
  font-size: 16px;
  font-weight: 600;
  color: var(--tg-text);
}
.doc-policy__stage {
  padding: 2px 10px;
  border-radius: var(--tg-radius-pill);
  font-size: 12px;
  background: var(--tg-blue-soft);
  color: var(--tg-blue);
}
.doc-policy__stage[data-stage='published'] {
  background: rgba(79, 174, 78, 0.14);
  color: var(--tg-green);
}
.doc-policy__stage[data-stage='retracted'] {
  background: rgba(229, 57, 53, 0.12);
  color: var(--tg-red);
}
.doc-policy__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.doc-policy__label {
  font-size: 13px;
  font-weight: 600;
  color: var(--tg-text-2);
}
.doc-policy__seg {
  display: flex;
  gap: 2px;
  padding: 3px;
  border-radius: var(--tg-radius-pill);
  background: rgba(15, 23, 42, 0.07);
}
.doc-policy__seg-item {
  flex: 1;
  height: 32px;
  border: 0;
  border-radius: var(--tg-radius-pill);
  background: transparent;
  color: var(--tg-text-2);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color var(--tg-dur) var(--tg-ease), color var(--tg-dur) var(--tg-ease);
}
.doc-policy__seg-item.is-active {
  background: var(--tg-surface);
  color: var(--tg-blue);
  font-weight: 600;
  box-shadow: var(--tg-shadow-1);
}
.doc-policy__seg-item:focus-visible {
  outline: 2px solid var(--tg-blue);
  outline-offset: 1px;
}
.doc-policy__row {
  display: flex;
  align-items: center;
}
.doc-policy__switch {
  display: flex;
  align-items: center;
  gap: 10px;
}
.doc-policy__switch span {
  display: flex;
  flex-direction: column;
  font-size: 14px;
  color: var(--tg-text);
}
.doc-policy__switch small {
  font-size: 12px;
  color: var(--tg-text-2);
}
.doc-policy__inline {
  display: flex;
  align-items: center;
  gap: 10px;
}
.doc-policy__control {
  width: 100%;
}
.doc-policy__hint {
  font-size: 12px;
  color: var(--tg-text-2);
}
.doc-policy__hint.is-warn {
  color: #d9822b;
}
.doc-policy__actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 10px;
  border-top: 1px solid var(--tg-border);
}
.doc-policy__action-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
</style>

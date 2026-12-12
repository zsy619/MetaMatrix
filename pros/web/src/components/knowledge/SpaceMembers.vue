<script setup lang="ts">
/**
 * 空间成员与角色（清单 069）。
 *
 * 角色：管理员（可再授权）、编辑者（可改节点）、浏览者（只看空间）。
 *
 * 结构说明（2026-12-12 重构）：
 *   原来这个弹窗把「成员管理」和十余项空间设置全部平铺在一个长页面里，
 *   正文区 scrollHeight 1117px / 视口 680px，内容溢出被裁切，且原生 input
 *   混排导致控件宽度参差。
 *   现在改成四段式：
 *     成员与角色  —— 高频操作，默认展开
 *     权限与公开  —— 分享可见性、评论权限、密级
 *     存储与备份  —— 保留期、备份计划、附件策略
 *     高级        —— 封面/主题色/Webhook/首页布局/跨项目迁移，默认折叠
 *   弹窗外壳换成 TgDialog，顺带拿到焦点陷阱与窄屏全屏。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  listSpaceMembers,
  removeSpaceMember,
  setSpaceMemberRole,
  type SpaceMember,
} from '../../api/knowledge_v6'
import { listDirectoryUsers, type DirectoryUser } from '../../api/directory'
import { friendlyApiMessage } from '../../utils/apiMessage'
import { SPACE_ROLE_LABELS, spaceRoleLabel } from '../../utils/kbRoleLabels'
import * as knowledgeApi from '../../api/knowledge'
import TgDialog from '../ui/TgDialog.vue'

type SectionKey = 'members' | 'access' | 'storage' | 'advanced'

const props = defineProps<{ projectId: string; spaceId?: string | null }>()
const visible = defineModel<boolean>({ default: false })

const section = ref<SectionKey>('members')

const SECTIONS: Array<{ key: SectionKey; label: string; hint: string }> = [
  { key: 'members', label: '成员与角色', hint: '谁在这个空间里，以及各自能做什么' },
  { key: 'access', label: '权限与公开', hint: '对外可见性、评论权限与密级门槛' },
  { key: 'storage', label: '存储与备份', hint: '保留期、备份计划与附件策略' },
  { key: 'advanced', label: '高级', hint: '封面、主题色、Webhook、跨项目迁移' },
]

const activeSection = computed(() => SECTIONS.find((s) => s.key === section.value) || SECTIONS[0])

const members = ref<SpaceMember[]>([])
const candidates = ref<DirectoryUser[]>([])
const pickedUser = ref('')
const pickedRole = ref('viewer')
const backupEnabled = ref(false)
const backupIntervalHours = ref(24)
const backupSaving = ref(false)
const loading = ref(false)
const savingSettings = ref(false)

const ROLE_LABEL = SPACE_ROLE_LABELS

async function load() {
  if (!props.projectId) return
  loading.value = true
  try {
    members.value = await listSpaceMembers(props.projectId)
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '加载成员失败'))
  } finally {
    loading.value = false
  }
}

async function searchUsers(q: string) {
  try {
    candidates.value = await listDirectoryUsers({ q, limit: 20 })
  } catch {
    candidates.value = []
  }
}

async function addMember() {
  if (!pickedUser.value) {
    ElMessage.warning('请先选择成员')
    return
  }
  try {
    await setSpaceMemberRole(props.projectId, pickedUser.value, pickedRole.value)
    ElMessage.success('成员已添加')
    pickedUser.value = ''
    await load()
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '添加成员失败'))
  }
}

async function changeRole(member: SpaceMember, role: string) {
  try {
    await setSpaceMemberRole(props.projectId, member.userId, role)
    ElMessage.success('角色已更新')
    await load()
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '更新角色失败'))
  }
}

async function removeMember(member: SpaceMember) {
  try {
    await ElMessageBox.confirm(`确定把「${member.name}」移出空间吗？`, '移除成员', {
      type: 'warning',
      customClass: 'rte-confirm-danger',
    })
  } catch {
    return
  }
  try {
    await removeSpaceMember(props.projectId, member.userId)
    ElMessage.success('成员已移除')
    await load()
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '移除成员失败'))
  }
}

watch(visible, (open) => {
  if (open) {
    // 每次打开回到「成员与角色」，避免上次停在高级页导致用户懵。
    section.value = 'members'
    void load()
    void searchUsers('')
  }
})


const migrateTargetProjectId = ref('')
const migrating = ref(false)
const secretMinRole = ref('admin')
const allowedExts = ref('')
const virusScan = ref(true)
const clamAvailable = ref(false)
const spaceSettings = ref({
  isPublic: false,
  publicSiteSlug: '',
  publicDomain: '',
  trashRetainDays: 30,
  viewerCanComment: false,
  versionRetainCount: 0,
  coverUrl: '',
  themeColor: '',
  webhookUrl: '',
  homeLayout: '',
  defaultTemplateId: '',
})
const groups = ref<knowledgeApi.KnowledgeSpaceGroup[]>([])
const newGroupName = ref('')

async function loadSpaceExtras() {
  if (!props.projectId || !props.spaceId) return
  try {
    const spaces = await knowledgeApi.listKnowledgeSpaces(props.projectId)
    const cur = spaces.find((s) => s.id === props.spaceId)
    if (cur) {
      spaceSettings.value = {
        isPublic: !!cur.isPublic,
        publicSiteSlug: String(cur.publicSiteSlug || ''),
        publicDomain: String(cur.publicDomain || ''),
        trashRetainDays: cur.trashRetainDays && cur.trashRetainDays > 0 ? cur.trashRetainDays : 30,
        viewerCanComment: !!cur.viewerCanComment,
        versionRetainCount: cur.versionRetainCount || 0,
        coverUrl: cur.coverUrl || '',
        themeColor: cur.themeColor || '',
        webhookUrl: (cur as any).webhookUrl || '',
        homeLayout: (cur as any).homeLayout || '',
        defaultTemplateId: cur.defaultTemplateId || '',
      }
    }
    groups.value = await knowledgeApi.listKnowledgeSpaceGroups(props.projectId, props.spaceId)
    await loadMediaPolicy()
    await loadClassGrants()
  } catch {
    /* ignore */
  }
}


async function migrateSpaceToProject() {
  if (!props.spaceId || !migrateTargetProjectId.value.trim()) return
  migrating.value = true
  try {
    await knowledgeApi.moveKnowledgeSpaceProject(props.projectId, props.spaceId, migrateTargetProjectId.value.trim())
    ElMessage.success('知识库已迁移到目标项目')
    migrateTargetProjectId.value = ''
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '跨项目迁移失败'))
  } finally {
    migrating.value = false
  }
}



async function loadBackupSchedule() {
  if (!props.spaceId) return
  try {
    const row = await knowledgeApi.getBackupSchedule(props.projectId, props.spaceId)
    backupEnabled.value = !!row.enabled
    backupIntervalHours.value = row.intervalHours || 24
  } catch {
    /* ignore */
  }
}

async function saveBackupSchedule() {
  if (!props.spaceId) return
  backupSaving.value = true
  try {
    await knowledgeApi.putBackupSchedule(props.projectId, props.spaceId, backupEnabled.value, backupIntervalHours.value)
    ElMessage.success('备份计划已保存')
  } catch (err) {
    ElMessage.error((err as Error)?.message || '保存备份计划失败')
  } finally {
    backupSaving.value = false
  }
}

async function loadMediaPolicy() {
  try {
    const row = await knowledgeApi.getMediaPolicy(props.projectId)
    allowedExts.value = row.allowedExts || ''
    virusScan.value = row.virusScan !== false
    clamAvailable.value = !!row.clamAvailable
  } catch { /* ignore */ }
}
async function saveMediaPolicy() {
  try {
    await knowledgeApi.putMediaPolicy(props.projectId, allowedExts.value, virusScan.value)
    ElMessage.success('类型白名单已保存')
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '保存类型白名单失败'))
  }
}
async function loadClassGrants() {
  try {
    const rows = await knowledgeApi.listClassGrants(props.projectId)
    const secret = rows.find((r) => r.classification === 'secret')
    if (secret?.minRole) secretMinRole.value = secret.minRole
  } catch { /* ignore */ }
}
async function saveClassGrant() {
  try {
    await knowledgeApi.putClassGrant(props.projectId, 'secret', secretMinRole.value)
    ElMessage.success('密级授权已保存')
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '保存密级授权失败'))
  }
}

async function saveSpaceSettings() {
  if (!props.spaceId) return
  savingSettings.value = true
  try {
    await knowledgeApi.updateKnowledgeSpace(props.projectId, props.spaceId, {
      isPublic: spaceSettings.value.isPublic,
      publicSiteSlug: spaceSettings.value.publicSiteSlug,
      publicDomain: spaceSettings.value.publicDomain,
      trashRetainDays: spaceSettings.value.trashRetainDays,
      viewerCanComment: spaceSettings.value.viewerCanComment,
      versionRetainCount: spaceSettings.value.versionRetainCount || 0,
      coverUrl: spaceSettings.value.coverUrl,
      themeColor: spaceSettings.value.themeColor,
      webhookUrl: spaceSettings.value.webhookUrl,
      homeLayout: spaceSettings.value.homeLayout,
      defaultTemplateId: spaceSettings.value.defaultTemplateId || undefined,
    })
    ElMessage.success('空间设置已保存')
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '保存空间设置失败'))
  } finally {
    savingSettings.value = false
  }
}

async function addGroup() {
  if (!props.spaceId || !newGroupName.value.trim()) return
  try {
    await knowledgeApi.createKnowledgeSpaceGroup(props.projectId, props.spaceId, {
      name: newGroupName.value.trim(),
      role: 'viewer',
    })
    newGroupName.value = ''
    await loadSpaceExtras()
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '创建用户组失败'))
  }
}

watch(
  () => [props.projectId, props.spaceId, visible.value] as const,
  () => {
    if (visible.value) void loadSpaceExtras()
    void loadBackupSchedule()
  },
)

onMounted(() => {
  if (visible.value) void load()
})
</script>

<template>
  <TgDialog
    v-model="visible"
    title="空间成员与角色"
    size="lg"
    hide-footer
    @cancel="visible = false"
  >
    <!-- 分区导航：把十余项设置拆开，避免正文长到溢出不滚动 -->
    <nav class="sm-nav" role="tablist" aria-label="空间设置分区">
      <button
        v-for="s in SECTIONS"
        :key="s.key"
        type="button"
        role="tab"
        class="sm-nav__item"
        :class="{ 'sm-nav__item--active': section === s.key }"
        :aria-selected="section === s.key"
        @click="section = s.key"
      >
        {{ s.label }}
      </button>
    </nav>
    <p class="sm-nav__hint">{{ activeSection.hint }}</p>

    <!-- 成员与角色 -->
    <section v-show="section === 'members'" class="sm-panel">
      <div class="sm-add">
        <el-select
          v-model="pickedUser"
          filterable
          remote
          clearable
          placeholder="搜索并选择成员"
          :remote-method="searchUsers"
          class="sm-add__picker"
        >
          <el-option v-for="u in candidates" :key="u.id" :label="`${u.name}（${u.email}）`" :value="u.id" />
        </el-select>
        <el-select v-model="pickedRole" class="sm-add__role">
          <el-option label="浏览者" value="viewer" />
          <el-option label="编辑者" value="editor" />
          <el-option label="管理员" value="admin" />
        </el-select>
        <el-button type="primary" @click="addMember">添加</el-button>
      </div>

      <el-table v-loading="loading" :data="members" size="small" border>
        <el-table-column label="成员" min-width="220">
          <template #default="{ row }">
            <div class="sm-user">
              <el-avatar :size="24" :src="row.avatar || undefined">{{ row.name.slice(0, 1) }}</el-avatar>
              <div>
                <div class="sm-user__name">{{ row.name }}</div>
                <div class="sm-user__mail">{{ row.email }}</div>
              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="角色" width="150">
          <template #default="{ row }">
            <el-tag v-if="row.isOwner" size="small" type="info">项目所有者</el-tag>
            <el-select
              v-else
              :model-value="row.role"
              size="small"
              @change="(role: string) => changeRole(row, role)"
            >
              <el-option v-for="(label, value) in ROLE_LABEL" :key="value" :label="label" :value="value" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80" align="right">
          <template #default="{ row }">
            <el-button v-if="!row.isOwner" link type="danger" @click="removeMember(row)">移除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <p class="sm-hint">
        浏览者（只读）只能查看空间目录、搜索与图谱，默认不能评论；编辑者可以改节点与结构化数据；管理员可以管理成员、用户组与团队模板。分享链接的「只读 / 可评论 / 可编辑」与这里是同一套能力分层。
      </p>

      <div class="sm-sub">
        <h4 class="sm-sub__title">用户组</h4>
        <div class="sm-group-add">
          <el-input v-model="newGroupName" placeholder="新用户组名称" maxlength="40" />
          <el-button size="small" @click="addGroup">添加组</el-button>
        </div>
        <ul v-if="groups.length" class="sm-groups">
          <li v-for="g in groups" :key="g.id">
            <span>{{ g.name }}</span>
            <span class="sm-groups__role">{{ spaceRoleLabel(g.role) }}</span>
          </li>
        </ul>
        <p v-else class="sm-hint sm-hint--empty">还没有用户组。组可以一次给一批人授权同一个角色。</p>
      </div>
    </section>

    <!-- 权限与公开 -->
    <section v-show="section === 'access'" class="sm-panel">
      <label class="sm-check">
        <el-checkbox v-model="spaceSettings.isPublic">整空间只读公开</el-checkbox>
        <span class="sm-check__hint">公开后任何拿到链接的人都能只读浏览公开文档。</span>
      </label>

      <div class="sm-field">
        <label class="sm-field__label" for="sm-slug">对外站点短链</label>
        <el-input id="sm-slug" v-model="spaceSettings.publicSiteSlug" placeholder="docs-demo" maxlength="64" />
        <p class="sm-hint">公开后访问 /site/短链，可只读打开公开文档；需先勾选「整空间只读公开」。</p>
      </div>

      <div class="sm-field">
        <label class="sm-field__label" for="sm-domain">自定义域名</label>
        <el-input id="sm-domain" v-model="spaceSettings.publicDomain" placeholder="docs.example.com" maxlength="255" />
        <p class="sm-hint">仅主机名；DNS/反代指向本站后访问 /site（无短链）走 by-host。不含自动 DNS 与 TLS 签发。</p>
      </div>

      <label class="sm-check">
        <el-checkbox v-model="spaceSettings.viewerCanComment">允许浏览者评论</el-checkbox>
        <span class="sm-check__hint">开启后浏览者可在文档与表格里留言。</span>
      </label>

      <div class="sm-field">
        <label class="sm-field__label" for="sm-secret-role">密级最低角色</label>
        <el-select id="sm-secret-role" v-model="secretMinRole" class="sm-field__control">
          <el-option label="管理员" value="admin" />
          <el-option label="编辑者" value="editor" />
          <el-option label="浏览者" value="viewer" />
        </el-select>
        <p class="sm-hint">标记为密级（secret）的内容，至少要达到这个角色才能打开。</p>
        <el-button size="small" @click="saveClassGrant">保存密级门槛</el-button>
      </div>

      <details class="sm-details">
        <summary>内外权限矩阵说明</summary>
        <ul>
          <li>空间浏览者：只读目录与文档；评论取决于「允许浏览者评论」。</li>
          <li>空间编辑者：可改节点/正文；不可改空间成员与删除空间（需管理员）。</li>
          <li>空间管理员：成员、组、空间设置、删除空间。</li>
          <li>外部分享：按分享角色（只读/可评论/可编辑），与空间成员独立；公开空间门户可只读打开公开正文（私有及子孙不出现）。</li>
          <li>继承：新文档默认继承空间成员角色；文档级策略（密级/冻结）可再收紧，不能放宽无空间角色的人。</li>
          <li>对照：空间「浏览者/编辑者/管理员」≈ 分享「只读/可编辑」+ 管理授权；组鉴权可叠加，取更高角色。</li>
          <li>节点 private + 名单：在空间权限之上再收紧可见性。</li>
          <li>嵌入多维表：分享「禁止复制」时服务端剥行（Stage 1）。挂 Base 的关联表登录取数会按记录级可见过滤（Stage 2 切片）；hydrate 不写回 data-sheet。无 Base 的纯知识表、部门/分组 grant 交叉仍未全量，不能当作已完整拒绝语义。</li>
        </ul>
      </details>
    </section>

    <!-- 存储与备份 -->
    <section v-show="section === 'storage'" class="sm-panel">
      <div class="sm-grid">
        <div class="sm-field">
          <label class="sm-field__label" for="sm-version-keep">版本保留条数</label>
          <el-input id="sm-version-keep" v-model.number="spaceSettings.versionRetainCount" type="number" :min="0" :max="500" />
          <p class="sm-hint">0 表示走全局默认。</p>
        </div>
        <div class="sm-field">
          <label class="sm-field__label" for="sm-trash-keep">回收站保留天数</label>
          <el-input id="sm-trash-keep" v-model.number="spaceSettings.trashRetainDays" type="number" :min="1" :max="3650" />
          <p class="sm-hint">超期后由清理任务自动清除。</p>
        </div>
      </div>

      <div class="sm-sub">
        <h4 class="sm-sub__title">定时备份</h4>
        <label class="sm-check">
          <el-checkbox v-model="backupEnabled">启用定时备份（服务端调度）</el-checkbox>
        </label>
        <div class="sm-field">
          <label class="sm-field__label" for="sm-backup-hours">间隔小时</label>
          <el-input id="sm-backup-hours" v-model.number="backupIntervalHours" type="number" :min="1" :max="720" class="sm-field__control" />
          <el-button size="small" :loading="backupSaving" @click="saveBackupSchedule">保存备份计划</el-button>
        </div>
        <p class="sm-hint">立即备份仍用空间首页的按钮；此处只配置周期。页面手测未验证。</p>
      </div>

      <div class="sm-sub">
        <h4 class="sm-sub__title">附件类型白名单</h4>
        <div class="sm-field">
          <label class="sm-field__label" for="sm-exts">允许扩展名（逗号分隔，空 = 仅黑名单）</label>
          <el-input id="sm-exts" v-model="allowedExts" placeholder="pdf,png,jpg,md,docx" />
        </div>
        <label class="sm-check">
          <el-checkbox v-model="virusScan">上传时病毒特征扫描（EICAR / 伪装可执行）</el-checkbox>
          <span class="sm-check__hint">
            本机 clamscan：{{ clamAvailable ? '已检测到，上传将调用' : '未安装，仅特征规则' }}。非完整企业 AV。
          </span>
        </label>
        <el-button size="small" @click="saveMediaPolicy">保存白名单与扫描策略</el-button>
      </div>
    </section>

    <!-- 高级 -->
    <section v-show="section === 'advanced'" class="sm-panel">
      <div class="sm-grid">
        <div class="sm-field">
          <label class="sm-field__label" for="sm-cover">封面 URL</label>
          <el-input id="sm-cover" v-model="spaceSettings.coverUrl" placeholder="https://…" />
        </div>
        <div class="sm-field">
          <label class="sm-field__label" for="sm-theme">主题色</label>
          <el-input id="sm-theme" v-model="spaceSettings.themeColor" placeholder="#1677ff" />
        </div>
      </div>

      <div class="sm-field">
        <label class="sm-field__label" for="sm-webhook">Webhook URL</label>
        <el-input id="sm-webhook" v-model="spaceSettings.webhookUrl" type="url" placeholder="https://example.com/hooks/kb" />
        <p class="sm-hint">节点创建与文档保存时 POST JSON；留空关闭。页面手测未验证。</p>
      </div>

      <div class="sm-field">
        <label class="sm-field__label" for="sm-layout">首页布局 JSON</label>
        <el-input
          id="sm-layout"
          v-model="spaceSettings.homeLayout"
          type="textarea"
          :rows="3"
          placeholder='{"order":["health","quality","events","similar"],"hidden":[]}'
        />
        <p class="sm-hint">order 控制卡片顺序，hidden 隐藏卡片。可用键：health / quality / events / similar。</p>
      </div>

      <div class="sm-sub">
        <h4 class="sm-sub__title">跨项目迁移</h4>
        <div class="sm-field">
          <label class="sm-field__label" for="sm-migrate">目标项目 ID</label>
          <el-input id="sm-migrate" v-model="migrateTargetProjectId" placeholder="uuid" />
          <el-button
            size="small"
            :loading="migrating"
            :disabled="migrating || !migrateTargetProjectId.trim()"
            @click="migrateSpaceToProject"
          >
            迁移整库到该项目
          </el-button>
        </div>
        <p class="sm-hint">
          调用 MoveSpaceProject；需对两端项目有编辑权限。跨项目后：节点/文档归属目标项目；分享链接与密级策略随文档走；原项目成员不会自动获得目标项目角色，需在目标项目重新授权。页面手测未验证。
        </p>
      </div>

      <div class="sm-actions">
        <el-button type="primary" :loading="savingSettings" @click="saveSpaceSettings">保存空间设置</el-button>
      </div>
    </section>
  </TgDialog>
</template>

<style scoped>
/* ---- 分区导航：灰底容器 + 白色药丸选中块（AGENTS.md 分段控件规范） ---- */
.sm-nav {
  display: flex;
  gap: 2px;
  padding: 3px;
  margin-bottom: 4px;
  background: var(--tg-surface-2, #f4f4f5);
  border-radius: 10px;
}
.sm-nav__item {
  flex: 1;
  height: 30px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--tg-text-2, #707579);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color var(--tg-dur, 160ms) var(--tg-ease, ease), color var(--tg-dur, 160ms) var(--tg-ease, ease);
}
.sm-nav__item:hover {
  color: var(--tg-text, #0f0f0f);
}
.sm-nav__item--active {
  background: var(--tg-surface, #fff);
  color: var(--tg-text, #0f0f0f);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}
.sm-nav__hint {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--tg-text-3, #8e8e8e);
}

/* ---- 面板 ---- */
.sm-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* ---- 添加成员行 ---- */
.sm-add {
  display: flex;
  gap: 8px;
}
.sm-add__picker {
  flex: 1;
  min-width: 0;
}
.sm-add__role {
  width: 110px;
  flex: none;
}

/* ---- 成员表格 ---- */
.sm-user {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sm-user__name {
  font-size: 13px;
  color: var(--el-text-color-primary);
}
.sm-user__mail {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* ---- 字段 ---- */
.sm-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
}
.sm-field__label {
  font-size: 13px;
  font-weight: 500;
  color: var(--tg-text, #0f0f0f);
}
.sm-field__control {
  width: 180px;
}
/* 两列并排，窄屏回落单列 */
.sm-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
@media (max-width: 640px) {
  .sm-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .sm-add {
    flex-wrap: wrap;
  }
  .sm-add__picker {
    flex: 1 1 100%;
  }
  .sm-add__role {
    flex: 1;
    width: auto;
  }
}

/* ---- 勾选项 ---- */
.sm-check {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sm-check__hint {
  font-size: 12px;
  color: var(--tg-text-2, #707579);
}

/* ---- 提示 ---- */
.sm-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--tg-text-2, #707579);
}
.sm-hint--empty {
  color: var(--tg-text-3, #8e8e8e);
}

/* ---- 子区块 ---- */
.sm-sub {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid var(--tg-border, #e6e6e6);
}
.sm-sub__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--tg-text, #0f0f0f);
}

/* ---- 用户组 ---- */
.sm-group-add {
  display: flex;
  gap: 8px;
}
.sm-groups {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sm-groups li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 10px;
  font-size: 13px;
  border-radius: 8px;
  background: var(--tg-surface-2, #f4f4f5);
}
.sm-groups__role {
  font-size: 12px;
  color: var(--tg-text-2, #707579);
}

/* ---- 权限矩阵折叠 ---- */
.sm-details {
  font-size: 12px;
  line-height: 1.7;
  color: var(--tg-text-2, #707579);
}
.sm-details summary {
  cursor: pointer;
  color: var(--tg-text, #0f0f0f);
  font-weight: 500;
}
.sm-details ul {
  margin: 8px 0 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sm-actions {
  display: flex;
  justify-content: flex-end;
  padding-top: 4px;
}
</style>

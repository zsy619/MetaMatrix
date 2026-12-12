<script setup lang="ts">
/**
 * 空间成员与角色（清单 069）。
 *
 * 角色：管理员（可再授权）、编辑者（可改节点）、浏览者（只看空间）。
 */
import { onMounted, ref, watch } from 'vue'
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

const props = defineProps<{ projectId: string; spaceId?: string | null }>()
const visible = defineModel<boolean>({ default: false })

const members = ref<SpaceMember[]>([])
const candidates = ref<DirectoryUser[]>([])
const pickedUser = ref('')
const pickedRole = ref('viewer')
const backupEnabled = ref(false)
const backupIntervalHours = ref(24)
const backupSaving = ref(false)
const loading = ref(false)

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
  <el-dialog v-model="visible" title="空间成员与角色" width="620px" append-to-body>
    <div class="space-members">
      <div class="space-members__add">
        <el-select
          v-model="pickedUser"
          filterable
          remote
          clearable
          placeholder="搜索并选择成员"
          :remote-method="searchUsers"
          class="space-members__picker"
        >
          <el-option v-for="u in candidates" :key="u.id" :label="`${u.name}（${u.email}）`" :value="u.id" />
        </el-select>
        <el-select v-model="pickedRole" class="space-members__role">
          <el-option label="浏览者" value="viewer" />
          <el-option label="编辑者" value="editor" />
          <el-option label="管理员" value="admin" />
        </el-select>
        <el-button type="primary" @click="addMember">添加</el-button>
      </div>

      <el-table v-loading="loading" :data="members" size="small" border>
        <el-table-column label="成员" min-width="220">
          <template #default="{ row }">
            <div class="space-members__user">
              <el-avatar :size="24" :src="row.avatar || undefined">{{ row.name.slice(0, 1) }}</el-avatar>
              <div>
                <div class="space-members__name">{{ row.name }}</div>
                <div class="space-members__mail">{{ row.email }}</div>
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
      <p class="space-members__hint">
        浏览者（只读）只能查看空间目录、搜索与图谱，默认不能评论；编辑者可以改节点与结构化数据；管理员可以管理成员、用户组与团队模板。分享链接的「只读 / 可评论 / 可编辑」与这里是同一套能力分层。

    <div v-if="spaceId" class="space-members__settings">
      <h4>空间设置</h4>
      <label class="space-members__field"><input v-model="spaceSettings.isPublic" type="checkbox" /> 整空间只读公开</label>
      <label class="space-members__field">对外站点短链
        <input v-model="spaceSettings.publicSiteSlug" type="text" placeholder="docs-demo" maxlength="64" />
        <span class="space-members__hint">公开后访问 /site/短链，可只读打开公开文档；需勾选整空间公开</span>
      </label>
      <label class="space-members__field">自定义域名
        <input v-model="spaceSettings.publicDomain" type="text" placeholder="docs.example.com" maxlength="255" />
        <span class="space-members__hint">仅主机名；DNS/反代指向本站后访问 /site（无短链）走 by-host；无自动 DNS/TLS</span>
      </label>
      <details class="space-members__matrix">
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
      <label class="space-members__field"><input v-model="spaceSettings.viewerCanComment" type="checkbox" /> 允许浏览者评论</label>
      <label class="space-members__field">版本保留条数（0=全局默认）
        <input v-model.number="spaceSettings.versionRetainCount" type="number" min="0" max="500" />
      </label>
      <label class="space-members__field">回收站保留天数
        <input v-model.number="spaceSettings.trashRetainDays" type="number" min="1" max="3650" />
      </label>
      <label class="space-members__field">封面 URL
        <input v-model="spaceSettings.coverUrl" type="text" placeholder="https://..." />
      </label>
      <label class="space-members__field">主题色
        <input v-model="spaceSettings.themeColor" type="text" placeholder="#1677ff" />
      </label>
      <label class="space-members__field">Webhook URL
        <input v-model="spaceSettings.webhookUrl" type="url" placeholder="https://example.com/hooks/kb" />
      </label>
      <p class="space-members__hint">节点创建与文档保存时 POST JSON；留空关闭。页面手测未验证。</p>
      <label class="space-members__field">首页布局 JSON
        <textarea v-model="spaceSettings.homeLayout" rows="3" placeholder='{"order":["health","quality","events","similar"],"hidden":[]}'></textarea>
      </label>
      <p class="space-members__hint">order 控制卡片顺序，hidden 隐藏卡片。可用键：health / quality / events / similar。</p>
      
      <div class="space-members__policy">
        <h4>定时备份</h4>
        <label class="space-members__field"><input v-model="backupEnabled" type="checkbox" /> 启用定时备份（服务端调度）</label>
        <label class="space-members__field">间隔小时
          <input v-model.number="backupIntervalHours" type="number" min="1" max="720" />
        </label>
        <button type="button" :disabled="backupSaving" @click="saveBackupSchedule">保存备份计划</button>
        <p class="space-members__hint">立即备份仍用空间首页按钮；此处只配置周期。页面手测未验证。</p>
      </div>
      <div class="space-members__policy">
        <h4>附件类型白名单</h4>
        <label class="space-members__field">允许扩展名（逗号分隔，空=仅黑名单）
          <input v-model="allowedExts" type="text" placeholder="pdf,png,jpg,md,docx" />
        </label>
        <label class="space-members__field"><input v-model="virusScan" type="checkbox" /> 上传时病毒特征扫描（EICAR/伪装可执行；可选 clamscan）</label>
        <p class="space-members__hint">项目级开关：关闭后仍拦截危险扩展名；开启后走 ScanUploadBytes（EICAR/伪装可执行）。本机 clamscan：{{ clamAvailable ? '已检测到，上传将调用' : '未安装，仅特征规则' }}。非完整企业 AV。</p>
        <button type="button" @click="saveMediaPolicy">保存白名单与扫描策略</button>
        <h4>密级授权</h4>
        <label class="space-members__field">secret 最低角色
          <select v-model="secretMinRole">
            <option value="admin">admin</option>
            <option value="editor">editor</option>
            <option value="viewer">viewer</option>
          </select>
        </label>
        <button type="button" @click="saveClassGrant">保存密级</button>
      </div>
<div class="space-members__migrate">
        <h4>跨项目迁移</h4>
        <label class="space-members__field">目标项目 ID
          <input v-model="migrateTargetProjectId" type="text" placeholder="uuid" />
        </label>
        <button type="button" :disabled="migrating || !migrateTargetProjectId.trim()" @click="migrateSpaceToProject">迁移整库到该项目</button>
        <p class="space-members__hint">调用 MoveSpaceProject；需对两端项目有编辑权限。跨项目后：节点/文档归属目标项目；分享链接与密级策略随文档走；原项目成员不会自动获得目标项目角色，需在目标项目重新授权。页面手测未验证。</p>
      </div>

      <el-button size="small" type="primary" @click="saveSpaceSettings">保存空间设置</el-button>
      <h4>用户组</h4>
      <div class="space-members__group-add">
        <input v-model="newGroupName" type="text" placeholder="新用户组名称" />
        <el-button size="small" @click="addGroup">添加组</el-button>
      </div>
      <ul>
        <li v-for="g in groups" :key="g.id">{{ g.name }} · {{ spaceRoleLabel(g.role) }}</li>
      </ul>
    </div>
      </p>
    </div>
  </el-dialog>
</template>

<style scoped>
.space-members__add {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}
.space-members__picker {
  flex: 1;
}
.space-members__role {
  width: 110px;
}
.space-members__user {
  display: flex;
  align-items: center;
  gap: 8px;
}
.space-members__name {
  font-size: 13px;
  color: var(--el-text-color-primary);
}
.space-members__mail {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.space-members__hint {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>

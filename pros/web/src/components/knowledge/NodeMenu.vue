<script setup lang="ts">
/**
 * 知识树节点菜单：右键与「⋯」共用一份，避免 el-dropdown 嵌在可拖拽树里点不动。
 */
import {
  CopyDocument,
  Delete,
  DeleteFilled,
  DocumentAdd,
  DocumentCopy,
  EditPen,
  FolderChecked,
  Link,
  Share,
  Star,
  View,
} from '@element-plus/icons-vue'
import type { KnowledgeNode } from '../../api/knowledge'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { placeNodeMenu } from './nodeMenuPlacement'
import { ARCHIVE_MENU_LABEL } from '../../utils/kbArchiveVsPublish'

const props = defineProps<{
  node: KnowledgeNode
  x: number
  y: number
  pinned?: boolean
}>()

const emit = defineEmits<{ command: [cmd: string, node: KnowledgeNode] }>()

const menuEl = ref<HTMLElement | null>(null)
const pos = ref<{ left: number; top: number }>({ left: props.x, top: props.y })

function fitToViewport() {
  const el = menuEl.value
  if (!el || typeof window === 'undefined') return
  // 先按视口上限量自然高度，再决定是否上移或内部滚动
  const margin = 8
  el.style.maxHeight = Math.max(0, window.innerHeight - margin * 2) + 'px'
  const placed = placeNodeMenu({
    x: props.x,
    y: props.y,
    menuWidth: el.offsetWidth,
    menuHeight: el.scrollHeight + (el.offsetHeight - el.clientHeight),
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    margin,
  })
  pos.value = { left: placed.left, top: placed.top }
  el.style.maxHeight = placed.maxHeight + 'px'
}

onMounted(() => {
  void nextTick(fitToViewport)
  window.addEventListener('resize', fitToViewport)
})
onBeforeUnmount(() => window.removeEventListener('resize', fitToViewport))
watch(() => [props.x, props.y], () => void nextTick(fitToViewport))

const menuStyle = computed(() => ({
  left: pos.value.left + 'px',
  top: pos.value.top + 'px',
}))
</script>

<template>
  <div ref="menuEl" class="node-menu" :style="menuStyle" @click.stop>
    <button type="button" @click="emit('command', 'child', node)">
      <el-icon><DocumentAdd /></el-icon>在此新建
    </button>
    <button type="button" @click="emit('command', 'sibling', node)">
      <el-icon><DocumentCopy /></el-icon>新建同级文档
    </button>
    <button type="button" @click="emit('command', 'rename', node)">
      <el-icon><EditPen /></el-icon>重命名
    </button>
    <button type="button" @click="emit('command', 'favorite', node)">
      <el-icon><Star /></el-icon>
      {{ node.favorite ? '取消收藏' : '收藏' }}
    </button>
    <button type="button" @click="emit('command', 'copy', node)">
      <el-icon><CopyDocument /></el-icon>复制节点
    </button>
    <button type="button" @click="emit('command', 'clone', node)">
      <el-icon><CopyDocument /></el-icon>克隆引用
    </button>
    <button type="button" @click="emit('command', 'hoist', node)">
      <el-icon><FolderChecked /></el-icon>聚焦此节点
    </button>
    <button v-if="node.documentId" type="button" @click="emit('command', 'split', node)">
      <el-icon><Share /></el-icon>分屏打开
    </button>
    <button type="button" @click="emit('command', 'path', node)">
      <el-icon><CopyDocument /></el-icon>复制路径
    </button>
    <!-- 条 002：节点深链。文档深链与 @ mention 同一套路由；节点深链用于在树里定位。 -->
    <button v-if="node.documentId" type="button" @click="emit('command', 'link', node)">
      <el-icon><Link /></el-icon>复制链接
    </button>
    <button type="button" @click="emit('command', 'node-id', node)">
      <el-icon><Link /></el-icon>复制节点 ID
    </button>
    <button v-if="node.documentId" type="button" @click="emit('command', 'tab', node)">
      <el-icon><Share /></el-icon>在新标签打开
    </button>
    <button type="button" @click="emit('command', 'siblings', node)">
      <el-icon><FolderChecked /></el-icon>收起同级
    </button>
    <button type="button" @click="emit('command', 'pin', node)">
      <el-icon><Star /></el-icon>{{ pinned ? '取消钉住' : '钉住' }}
    </button>
    <button type="button" @click="emit('command', 'forget-recent', node)">
      <el-icon><Delete /></el-icon>从最近打开移除
    </button>
    <button type="button" @click="emit('command', 'move', node)">
      <el-icon><FolderChecked /></el-icon>移动到…
    </button>
    <button
      v-if="node.nodeType === 'doc' && node.documentId"
      type="button"
      @click="emit('command', 'mindmap', node)"
    >
      <el-icon><Share /></el-icon>转为思维导图
    </button>
    <button type="button" @click="emit('command', 'access', node)">
      <el-icon><View /></el-icon>可见范围
    </button>
    <button type="button" @click="emit('command', 'archive', node)">
      <el-icon><FolderChecked /></el-icon>{{ ARCHIVE_MENU_LABEL }}
    </button>
    <button type="button" class="is-danger" @click="emit('command', 'trash', node)">
      <el-icon><Delete /></el-icon>移入回收站
    </button>
    <button type="button" class="is-danger" @click="emit('command', 'delete', node)">
      <el-icon><DeleteFilled /></el-icon>删除（含子节点）
    </button>
  </div>
</template>

<style scoped>
.node-menu {
  position: fixed;
  /* max-height 含内边距与边框，否则总高度会多出约 10px 伸出视口 */
  box-sizing: border-box;
  z-index: 3000;
  min-width: 168px;
  /* body 锁了 overflow:hidden，菜单过长时只能自己滚动，否则底部会被视口裁掉 */
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  padding: 4px;
  border-radius: 8px;
  background: var(--mm-surface, #fff);
  border: 1px solid var(--mm-line, #e5e6eb);
  box-shadow: 0 6px 20px rgb(0 0 0 / 12%);
  display: flex;
  flex-direction: column;
}
.node-menu button {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 0;
  background: none;
  text-align: left;
  padding: 7px 10px;
  border-radius: 6px;
  font-size: 13px;
  color: var(--mm-text, #1d2129);
  cursor: pointer;
}
.node-menu .el-icon {
  font-size: 15px;
  color: var(--mm-muted, #86909c);
}
.node-menu button:hover {
  background: var(--el-fill-color-light, #f2f3f5);
}
.node-menu button.is-danger {
  color: var(--el-color-danger, #f5222d);
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'

const props = defineProps(nodeViewProps)

/** 原组件类型：给作者一个「这是哪来的块」的提示。 */
const originType = computed(() => String(props.node.attrs.originType || '未知组件'))
/** 原始 HTML：只作为文本展示，不注入 DOM（避免脚本与事件属性）。 */
const raw = computed(() => String(props.node.attrs.raw || ''))
</script>

<template>
  <NodeViewWrapper class="rte-unknown-block">
    <div class="rte-unknown-block__head">
      <span class="rte-unknown-block__badge">未知组件</span>
      <span class="rte-unknown-block__type">{{ originType }}</span>
    </div>
    <p class="rte-unknown-block__hint">
      这段内容由当前版本不认识的组件创建，已原样保留，保存时不会被丢掉。
    </p>
    <details v-if="raw" class="rte-unknown-block__raw">
      <summary>查看原始内容</summary>
      <pre>{{ raw }}</pre>
    </details>
  </NodeViewWrapper>
</template>

<style scoped>
.rte-unknown-block {
  display: block;
  margin: 12px 0;
  padding: 12px 14px;
  border: 1px dashed var(--tg-border-strong);
  border-radius: var(--tg-radius-md);
  background: var(--tg-surface-2);
  color: var(--tg-text);
}

.rte-unknown-block__head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.rte-unknown-block__badge {
  padding: 2px 8px;
  border-radius: var(--tg-radius-pill);
  background: var(--tg-yellow);
  color: #3a2a00;
  font-size: 12px;
  font-weight: 600;
}

.rte-unknown-block__type {
  font-size: 13px;
  color: var(--tg-text-2);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.rte-unknown-block__hint {
  margin: 0;
  font-size: 13px;
  color: var(--tg-text-2);
}

.rte-unknown-block__raw {
  margin-top: 8px;
  font-size: 12px;
  color: var(--tg-text-2);
}

.rte-unknown-block__raw pre {
  margin: 6px 0 0;
  padding: 8px 10px;
  max-height: 180px;
  overflow: auto;
  border-radius: var(--tg-radius-sm);
  background: var(--tg-surface-3);
  white-space: pre-wrap;
  word-break: break-all;
}
</style>

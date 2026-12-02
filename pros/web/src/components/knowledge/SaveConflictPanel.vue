<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  describeBlockMerge,
  htmlPreviewText,
  listConflictBlocks,
  mergeConflictHtml,
  summarizeBlockMerge,
  type BlockConflictChoice,
  type SaveConflictChoice,
  type SaveConflictVersions,
} from './saveConflict'
import { differingParagraphs } from './conflictParagraphs'

const props = defineProps<{
  versions: SaveConflictVersions
  remoteVersion?: number | string
}>()

const emit = defineEmits<{
  choose: [choice: SaveConflictChoice, blockChoices?: Record<string, BlockConflictChoice>]
}>()

const blockChoices = ref<Record<string, BlockConflictChoice>>({})
const conflictBlocks = computed(() => listConflictBlocks(props.versions))
watch(
  conflictBlocks,
  (blocks) => {
    const next: Record<string, BlockConflictChoice> = {}
    for (const block of blocks) next[block.id] = blockChoices.value[block.id] || 'both'
    blockChoices.value = next
  },
  { immediate: true },
)

const minePreview = computed(() => htmlPreviewText(props.versions.mineHtml))
const theirsPreview = computed(() => htmlPreviewText(props.versions.theirsHtml))
const theirsHeading = computed(() => props.versions.theirsLabel || '对方的版本')
const mineHeading = computed(() => props.versions.mineLabel || '你的版本')
const mergePreview = computed(() => htmlPreviewText(mergeConflictHtml(props.versions, blockChoices.value), 360))
const mergeSummary = computed(() => describeBlockMerge(summarizeBlockMerge(props.versions)))
const paragraphPairs = computed(() =>
  conflictBlocks.value.length ? [] : differingParagraphs(props.versions.mineHtml, props.versions.theirsHtml),
)

function previewBlock(html: string) {
  return htmlPreviewText(html, 120)
}

function setBlockChoice(id: string, choice: BlockConflictChoice) {
  blockChoices.value = { ...blockChoices.value, [id]: choice }
}

function choose(choice: SaveConflictChoice) {
  if (choice === 'merge' && Object.keys(blockChoices.value).length) {
    emit('choose', 'merge', { ...blockChoices.value })
    return
  }
  emit('choose', choice)
}
</script>

<template>
  <div class="save-conflict-panel" role="dialog" aria-modal="true" aria-labelledby="save-conflict-title">
    <h2 id="save-conflict-title">保存冲突</h2>
    <p class="save-conflict-panel__hint">
      远端已有更新{{ remoteVersion != null && remoteVersion !== '' ? `（版本 ${remoteVersion}）` : '' }}。
      请选择保留谁的版本，或把两边合在一起。若正文有稳定块 ID，合并会按块去重，冲突块可选择保留哪一边或并排保留；否则仍是先对方后本地整篇拼接。合并不清洗审阅标记，也不是飞书级三方合并。
    </p>
    <div class="save-conflict-panel__cols">
      <section class="save-conflict-panel__col" data-side="mine">
        <h3>{{ mineHeading }}</h3>
        <pre class="save-conflict-panel__preview">{{ minePreview || '（空）' }}</pre>
      </section>
      <section class="save-conflict-panel__col" data-side="theirs">
        <h3>{{ theirsHeading }}</h3>
        <pre class="save-conflict-panel__preview">{{ theirsPreview || '（空）' }}</pre>
      </section>
    </div>
    <section v-if="paragraphPairs.length" class="save-conflict-panel__blocks">
      <h3>不一样的段落</h3>
      <article v-for="(pair, index) in paragraphPairs" :key="index" class="save-conflict-panel__block">
        <div class="save-conflict-panel__block-previews">
          <pre class="save-conflict-panel__preview" data-side="theirs">{{ pair.theirs || '（空）' }}</pre>
          <pre class="save-conflict-panel__preview" data-side="mine">{{ pair.mine || '（空）' }}</pre>
        </div>
      </article>
    </section>
    <section v-if="conflictBlocks.length" class="save-conflict-panel__blocks">
      <h3>冲突块</h3>
      <p class="save-conflict-panel__hint">可按块选择保留哪一边；未改的默认并排保留。不是飞书级三方合并。</p>
      <article
        v-for="block in conflictBlocks"
        :key="block.id"
        class="save-conflict-panel__block"
        :data-conflict-block="block.id"
      >
        <div class="save-conflict-panel__block-previews">
          <pre class="save-conflict-panel__preview" data-side="theirs">{{ previewBlock(block.theirsHtml) || '（空）' }}</pre>
          <pre class="save-conflict-panel__preview" data-side="mine">{{ previewBlock(block.mineHtml) || '（空）' }}</pre>
        </div>
        <div class="save-conflict-panel__block-actions">
          <button
            type="button"
            data-block-choice="theirs"
            :class="{ 'is-active': (blockChoices[block.id] || 'both') === 'theirs' }"
            @click="setBlockChoice(block.id, 'theirs')"
          >用对方的</button>
          <button
            type="button"
            data-block-choice="both"
            :class="{ 'is-active': (blockChoices[block.id] || 'both') === 'both' }"
            @click="setBlockChoice(block.id, 'both')"
          >并排保留</button>
          <button
            type="button"
            data-block-choice="mine"
            :class="{ 'is-active': (blockChoices[block.id] || 'both') === 'mine' }"
            @click="setBlockChoice(block.id, 'mine')"
          >用我的</button>
        </div>
      </article>
    </section>
    <section class="save-conflict-panel__merge" data-side="merge">
      <h3>合并预览</h3>
      <p class="save-conflict-panel__hint">{{ mergeSummary }}</p>
      <pre class="save-conflict-panel__preview">{{ mergePreview || '（空）' }}</pre>
    </section>
    <footer class="save-conflict-panel__actions">
      <button type="button" data-action="theirs" @click="choose('theirs')">用对方的版本</button>
      <button type="button" data-action="merge" @click="choose('merge')">合并两边</button>
      <button type="button" class="is-primary" data-action="mine" @click="choose('mine')">用我的版本</button>
    </footer>
  </div>
</template>

<style scoped>
.save-conflict-panel {
  position: relative;
  z-index: 20;
  margin: 12px 16px 0;
  padding: 16px 18px;
  border: 1px solid var(--mm-line, #e5e6eb);
  border-radius: 8px;
  background: var(--mm-bg, #fff);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
}
.save-conflict-panel h2 {
  margin: 0 0 8px;
  font-size: 16px;
}
.save-conflict-panel__hint {
  margin: 0 0 12px;
  color: var(--mm-text-2, #4e5969);
  font-size: 13px;
  line-height: 1.5;
}
.save-conflict-panel__cols {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.save-conflict-panel__col {
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--mm-line, #e5e6eb);
  border-radius: 6px;
  background: var(--mm-fill, #f7f8fa);
}
.save-conflict-panel__col h3 {
  margin: 0 0 6px;
  font-size: 13px;
}
.save-conflict-panel__preview {
  margin: 0;
  max-height: 180px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color: var(--mm-text, #1d2129);
}
.save-conflict-panel__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
.save-conflict-panel__actions button {
  padding: 6px 12px;
  border: 1px solid var(--mm-line, #e5e6eb);
  border-radius: 6px;
  background: #fff;
  cursor: pointer;
}
.save-conflict-panel__actions .is-primary {
  border-color: var(--mm-blue, #1677ff);
  background: var(--mm-blue, #1677ff);
  color: #fff;
}

.save-conflict-panel__blocks {
  margin-top: 12px;
}
.save-conflict-panel__block {
  margin-top: 8px;
  padding: 8px 10px;
  border: 1px solid var(--mm-line, #e5e6eb);
  border-radius: 6px;
}
.save-conflict-panel__block-previews {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.save-conflict-panel__block-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}
.save-conflict-panel__block-actions button {
  padding: 4px 8px;
  border: 1px solid var(--mm-line, #e5e6eb);
  border-radius: 6px;
  background: #fff;
  cursor: pointer;
  font-size: 12px;
}
.save-conflict-panel__block-actions button.is-active {
  border-color: var(--mm-blue, #1677ff);
  color: var(--mm-blue, #1677ff);
}
</style>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'

type FormField = {
  id: string
  name: string
  type: string
  required: boolean
  options?: string[]
}

const route = useRoute()
const token = String(route.params.token || '')
const title = ref('填写表单')
const fields = ref<FormField[]>([])
const values = reactive<Record<string, unknown>>({})
const loading = ref(true)
const submitting = ref(false)
const done = ref(false)
const error = ref('')

const base = (import.meta.env.VITE_API_BASE as string | undefined) || '/api'

async function load() {
  loading.value = true
  error.value = ''
  try {
    const res = await fetch(`${base}/public/base-forms/${token}`)
    if (!res.ok) throw new Error('这个收集链接不可用')
    const body = (await res.json()) as { title?: string; fields?: FormField[] }
    title.value = body.title || '填写表单'
    fields.value = body.fields ?? []
    for (const field of fields.value) {
      values[field.id] = field.type === 'checkbox' ? false : field.type === 'multi_select' ? [] : ''
    }
  } catch (err) {
    error.value = (err as Error).message
  } finally {
    loading.value = false
  }
}

async function submit() {
  submitting.value = true
  const payload: Record<string, unknown> = {}
  for (const field of fields.value) {
    const raw = values[field.id]
    if (field.type === 'multi_select') {
      payload[field.id] = String(raw || '')
        .split(/[,、;；]/)
        .map((item) => item.trim())
        .filter(Boolean)
    } else if (field.type === 'number' || field.type === 'currency' || field.type === 'percent' || field.type === 'rating') {
      payload[field.id] = raw === '' || raw == null ? null : Number(raw)
    } else if (field.type === 'attachment') {
      const text = String(raw || '')
      payload[field.id] = text
        ? text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
            const [name, url] = line.split('|')
            return { name: (name || url || '').trim(), url: (url || name || '').trim() }
          })
        : []
    } else if (field.type === 'user' || field.type === 'user_group' || field.type === 'link') {
      payload[field.id] = String(raw || '')
        .split(/[,、;；]/)
        .map((item) => item.trim())
        .filter(Boolean)
    } else {
      payload[field.id] = raw
    }
  }
  try {
    const res = await fetch(`${base}/public/base-forms/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: payload }),
    })
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string; detail?: string } | null
      throw new Error(body?.detail || body?.message || '提交失败')
    }
    done.value = true
    ElMessage.success('已提交')
  } catch (err) {
    ElMessage.error((err as Error).message)
  } finally {
    submitting.value = false
  }
}

onMounted(load)
</script>

<template>
  <main class="form-fill">
    <h1>{{ title }}</h1>
    <p v-if="loading">正在打开表单…</p>
    <p v-else-if="error">{{ error }}</p>
    <p v-else-if="done">已收到。可以关闭这个页面。</p>
    <form v-else class="form-fill__body" @submit.prevent="submit">
      <label v-for="field in fields" :key="field.id" class="form-fill__row">
        <span>{{ field.name }}<i v-if="field.required">*</i></span>
        <textarea v-if="field.type === 'long_text'" v-model="values[field.id] as string" rows="4" />
        <textarea
          v-else-if="field.type === 'attachment'"
          v-model="values[field.id] as string"
          rows="3"
          placeholder="每行一个：文件名|https://地址"
        />
        <input
          v-else-if="field.type === 'user' || field.type === 'user_group' || field.type === 'link'"
          v-model="values[field.id]"
          :placeholder="field.type === 'link' ? '关联记录编号，多个用逗号分隔' : '成员或分组编号，多个用逗号分隔'"
        />
        <select v-else-if="field.type === 'single_select'" v-model="values[field.id]">
          <option value="">请选择</option>
          <option v-for="opt in field.options ?? []" :key="opt" :value="opt">{{ opt }}</option>
        </select>
        <input v-else-if="field.type === 'checkbox'" v-model="values[field.id]" type="checkbox" />
        <input v-else-if="field.type === 'date'" v-model="values[field.id]" type="date" />
        <input
          v-else
          v-model="values[field.id]"
          :type="field.type === 'number' || field.type === 'currency' || field.type === 'percent' || field.type === 'rating' ? 'number' : 'text'"
        />
      </label>
      <button type="submit" :disabled="submitting">{{ submitting ? '提交中…' : '提交' }}</button>
    </form>
  </main>
</template>

<style scoped>
.form-fill {
  max-width: 640px;
  margin: 32px auto;
  padding: 24px;
  background: #fff;
  border-radius: 12px;
}
.form-fill h1 { margin: 0 0 16px; font-size: 22px; }
.form-fill__body { display: flex; flex-direction: column; gap: 14px; }
.form-fill__row { display: flex; flex-direction: column; gap: 6px; font-weight: 650; }
.form-fill__row i { color: #e53935; font-style: normal; }
.form-fill__row input, .form-fill__row textarea, .form-fill__row select {
  min-height: 40px;
  border: 1px solid #d7dce2;
  border-radius: 12px;
  padding: 8px 12px;
  font: inherit;
}
.form-fill button[type='submit'] {
  min-height: 40px;
  border: 0;
  border-radius: 12px;
  background: #3390ec;
  color: #fff;
  font-weight: 700;
  cursor: pointer;
}
</style>

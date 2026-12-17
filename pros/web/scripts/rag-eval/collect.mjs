#!/usr/bin/env node
/**
 * 按夹具调用真实检索接口，记录命中结果（供 run.mjs 打分）。
 *
 * 需要：
 *   MM_TOKEN        登录后的 Bearer token（必填，不从别处推断）
 *   MM_PROJECT_ID   知识库空间所属项目（夹具 meta.projectId 为空时必填）
 *   MM_BASE_URL     默认 http://localhost:3000
 *
 * 用法：
 *   MM_TOKEN=... MM_PROJECT_ID=... node scripts/rag-eval/collect.mjs --fixtures fixtures.json --out results.json
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const args = { fixtures: path.join(process.cwd(), 'scripts/rag-eval/fixtures.json'), out: path.join(process.cwd(), 'scripts/rag-eval/results.json') }
for (let i = 2; i < process.argv.length; i += 1) {
  const key = process.argv[i]
  const value = process.argv[i + 1]
  if (key === '--fixtures') args.fixtures = path.resolve(value), (i += 1)
  else if (key === '--out') args.out = path.resolve(value), (i += 1)
  else if (key === '--help' || key === '-h') {
    console.log('用法: MM_TOKEN=... MM_PROJECT_ID=... node scripts/rag-eval/collect.mjs [--fixtures FILE] [--out FILE]')
    process.exit(0)
  }
}

const baseUrl = (process.env.MM_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '')
const token = String(process.env.MM_TOKEN || '').trim()
const fixtures = JSON.parse(readFileSync(args.fixtures, 'utf8'))
const projectId = String(process.env.MM_PROJECT_ID || fixtures.meta?.projectId || '').trim()
const k = Number(fixtures.meta?.k || 5)

if (!token) {
  console.error('缺少 MM_TOKEN：请先在浏览器登录，把 token 放进环境变量再跑。不会尝试任何绕过登录的方式。')
  process.exit(2)
}
if (!projectId) {
  console.error('缺少 MM_PROJECT_ID（或夹具 meta.projectId）：检索接口需要项目作用域。')
  process.exit(2)
}

async function search(query) {
  const url = `${baseUrl}/projects/${projectId}/knowledge/search?q=${encodeURIComponent(query)}&limit=${k}`
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (res.status === 401 || res.status === 403) {
    throw new Error(`检索接口返回 ${res.status}：token 失效或无该空间权限，请重新登录后再采集。`)
  }
  if (!res.ok) throw new Error(`检索接口返回 ${res.status} ${res.statusText}`)
  const body = await res.json()
  const list = Array.isArray(body) ? body : Array.isArray(body?.items) ? body.items : Array.isArray(body?.hits) ? body.hits : []
  return list.map((hit) => ({
    nodeId: String(hit?.nodeId ?? ''),
    documentId: String(hit?.documentId ?? ''),
    title: String(hit?.title ?? ''),
    degraded: hit?.degraded === true,
  }))
}

async function main() {
  const cases = []
  for (const item of fixtures.cases || []) {
    const hits = await search(item.query)
    cases.push({ ...item, hits })
    console.log(`${item.id}  ${hits.length} 条  ${item.query}`)
  }
  const payload = {
    meta: { generatedAt: new Date().toISOString(), baseUrl, projectId, k, fixtures: path.basename(args.fixtures) },
    cases,
  }
  writeFileSync(args.out, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  console.log(`已写 ${args.out}：${cases.length} 条结果`)
}

main().catch((error) => {
  console.error(String(error?.message || error))
  process.exit(1)
})

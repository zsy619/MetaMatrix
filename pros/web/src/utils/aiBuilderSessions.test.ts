import { beforeEach, describe, expect, it } from 'vitest'
import {
  MAX_AI_BUILD_SESSIONS,
  aiBuilderSessionsKey,
  deriveSessionTitle,
  loadAiBuildSessions,
  newAiBuildSessionId,
  parseAiBuildSessions,
  removeAiBuildSession,
  saveAiBuildSessions,
  serializeAiBuildSessions,
  sortAndTrimSessions,
  upsertAiBuildSession,
  type AiBuildSession,
} from './aiBuilderSessions'

function session(over: Partial<AiBuildSession> = {}): AiBuildSession {
  return {
    id: 's1',
    title: '合同审计',
    prompt: '帮我搭一个合同审计系统',
    plan: '方案…',
    tables: [{ name: 'contracts 合同台账', fields: ['合同编号'], status: 'done' }],
    thought: ['理解需求'],
    changes: [{ id: 1, target: 'contracts', field: '备注1', by: 'AI' }],
    nodes: [{ id: 'n1', lane: 0, name: '提交合同' }],
    relations: [{ from: 'contracts 合同台账', to: 'approvals 审批记录' }],
    createdAt: 1000,
    updatedAt: 2000,
    ...over,
  }
}

describe('parseAiBuildSessions', () => {
  it('空值返回空数组', () => {
    expect(parseAiBuildSessions(null)).toEqual([])
    expect(parseAiBuildSessions('')).toEqual([])
  })

  it('非法 JSON 不抛错', () => {
    expect(parseAiBuildSessions('{not json')).toEqual([])
  })

  it('非数组返回空数组', () => {
    expect(parseAiBuildSessions('{"a":1}')).toEqual([])
  })

  it('缺 id 或 prompt 的条目丢掉', () => {
    const raw = JSON.stringify([{ id: '', prompt: 'x' }, { id: 'a', prompt: '' }, session({ id: 'ok' })])
    const out = parseAiBuildSessions(raw)
    expect(out).toHaveLength(1)
    expect(out[0].id).toBe('ok')
  })

  it('表的脏字段被过滤，状态非法回落 pending', () => {
    const raw = JSON.stringify([
      session({
        tables: [
          { name: '  ', fields: ['x'], status: 'done' },
          { name: 'ok', fields: ['a', '', '  '], status: 'weird' },
        ] as never,
      }),
    ])
    const out = parseAiBuildSessions(raw)
    expect(out[0].tables).toHaveLength(1)
    expect(out[0].tables[0].name).toBe('ok')
    expect(out[0].tables[0].fields).toEqual(['a'])
    expect(out[0].tables[0].status).toBe('pending')
  })

  it('改动的 by 只认 me / AI', () => {
    const raw = JSON.stringify([
      session({ changes: [{ id: 1, target: 't', field: 'f', by: 'other' } as never] }),
    ])
    expect(parseAiBuildSessions(raw)[0].changes[0].by).toBe('me')
  })

  it('表关系连线脏数据被过滤，旧存档回落空数组', () => {
    const raw = JSON.stringify([
      session({ relations: [{ from: 'a', to: 'b' }, { from: '', to: 'b' }, { to: 'x' } as never] }),
    ])
    expect(parseAiBuildSessions(raw)[0].relations).toEqual([{ from: 'a', to: 'b' }])

    const legacy = parseAiBuildSessions(JSON.stringify([session({ relations: undefined } as never)]))
    expect(legacy[0].relations).toEqual([])
  })
})

describe('sortAndTrimSessions', () => {
  it('按更新时间倒序', () => {
    const out = sortAndTrimSessions([
      session({ id: 'a', updatedAt: 1 }),
      session({ id: 'b', updatedAt: 5 }),
      session({ id: 'c', updatedAt: 3 }),
    ])
    expect(out.map((s) => s.id)).toEqual(['b', 'c', 'a'])
  })

  it('超出上限裁掉最旧的', () => {
    const many = Array.from({ length: MAX_AI_BUILD_SESSIONS + 5 }, (_, i) =>
      session({ id: `s${i}`, updatedAt: i }),
    )
    const out = sortAndTrimSessions(many)
    expect(out).toHaveLength(MAX_AI_BUILD_SESSIONS)
    expect(out[0].id).toBe(`s${MAX_AI_BUILD_SESSIONS + 4}`)
  })
})

describe('upsert / remove', () => {
  it('同 id 覆盖而不是新增', () => {
    const first = upsertAiBuildSession([], session({ title: '旧' }))
    const second = upsertAiBuildSession(first, session({ title: '新' }))
    expect(second).toHaveLength(1)
    expect(second[0].title).toBe('新')
  })

  it('新 id 插到最前', () => {
    const first = upsertAiBuildSession([], session({ id: 'a' }))
    const second = upsertAiBuildSession(first, session({ id: 'b', updatedAt: 9999 }))
    expect(second.map((s) => s.id)).toEqual(['b', 'a'])
  })

  it('删除指定 id', () => {
    const list = [session({ id: 'a' }), session({ id: 'b' })]
    expect(removeAiBuildSession(list, 'a').map((s) => s.id)).toEqual(['b'])
  })
})

describe('deriveSessionTitle', () => {
  it('压掉换行并截断到 24 字', () => {
    const title = deriveSessionTitle('a\nb  c')
    expect(title).toBe('a b c')
    expect(deriveSessionTitle('x'.repeat(40))).toHaveLength(25)
  })

  it('空需求给出兜底标题', () => {
    expect(deriveSessionTitle('   ')).toBe('未命名会话')
  })
})

describe('newAiBuildSessionId', () => {
  it('同毫秒也不同 id', () => {
    expect(newAiBuildSessionId(1000)).not.toBe(newAiBuildSessionId(1000))
  })
})

describe('本地存储往返', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('存取往返一致', () => {
    saveAiBuildSessions('u1', [session()])
    const loaded = loadAiBuildSessions('u1')
    expect(loaded).toHaveLength(1)
    expect(loaded[0].prompt).toBe('帮我搭一个合同审计系统')
  })

  it('不同账号互不串数据', () => {
    saveAiBuildSessions('u1', [session({ id: 'a' })])
    saveAiBuildSessions('u2', [session({ id: 'b' })])
    expect(loadAiBuildSessions('u1').map((s) => s.id)).toEqual(['a'])
    expect(loadAiBuildSessions('u2').map((s) => s.id)).toEqual(['b'])
  })

  it('存的是排序裁剪后的结果', () => {
    const many = Array.from({ length: MAX_AI_BUILD_SESSIONS + 3 }, (_, i) =>
      session({ id: `s${i}`, updatedAt: i }),
    )
    saveAiBuildSessions('u1', many)
    expect(loadAiBuildSessions('u1')).toHaveLength(MAX_AI_BUILD_SESSIONS)
  })

  it('key 按账号分桶', () => {
    expect(aiBuilderSessionsKey('u1')).toContain('u1')
    expect(aiBuilderSessionsKey('u1')).not.toBe(aiBuilderSessionsKey('u2'))
  })
})

describe('serialize', () => {
  it('是合法 JSON', () => {
    expect(() => JSON.parse(serializeAiBuildSessions([session()]))).not.toThrow()
  })
})

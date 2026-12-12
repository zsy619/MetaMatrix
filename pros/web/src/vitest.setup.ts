/**
 * Vitest 全局准备：Node 22+ 在未传 --localstorage-file 时 globalThis.localStorage 不可用，
 * 部分 @vitest-environment happy-dom 用例仍会在 beforeEach 里调用 localStorage.clear。
 * 这里补一份内存实现，避免整批前端测试在 Homebrew Node 26 上集体失败。
 */
const g = globalThis as typeof globalThis & { localStorage?: Storage }

function needsPolyfill(store: Storage | undefined): boolean {
  if (!store) return true
  try {
    return typeof store.clear !== 'function' || typeof store.getItem !== 'function'
  } catch {
    return true
  }
}

if (needsPolyfill(g.localStorage)) {
  const mem = new Map<string, string>()
  g.localStorage = {
    get length() {
      return mem.size
    },
    clear() {
      mem.clear()
    },
    getItem(key: string) {
      return mem.has(key) ? mem.get(key)! : null
    },
    setItem(key: string, value: string) {
      mem.set(String(key), String(value))
    },
    removeItem(key: string) {
      mem.delete(String(key))
    },
    key(index: number) {
      return Array.from(mem.keys())[index] ?? null
    },
  } as Storage
}

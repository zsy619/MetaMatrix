/**
 * 画布 presence 接入层：把「谁的光标在画布哪里」接到既有的协同通道上。
 *
 * 只用 awareness（临时状态，不落库），不碰 Yjs 文档内容：
 * 画布的 current_data 是模板专属 JSON，直接做 CRDT 需要 100 多份迁移器，
 * 风险远大于收益；presence 是纯展示层，可以先落地。
 */
import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { getToken } from '../../api/http'
import { requestCollabTicket } from '../../api/documents'
import { useAuthStore } from '../../stores/auth'
import { collabCaretColor } from '../knowledge/collab/collabAwareness'
import { createCollabYDoc, LiveCollabSession } from '../knowledge/collab/yDocCollab'
import {
  CANVAS_CURSOR_THROTTLE_MS,
  canvasCursorFromPointer,
  canvasPeersFromStates,
  pickCanvasBlockId,
  type CanvasPeer,
} from './canvasPresence'

export type UseCanvasPresenceOptions = {
  /** 当前画布文档 id；没有就不连线。 */
  documentId: () => string | null
  /** 当前缩放比例。 */
  zoom: () => number
  /** 视口元素（用来算内容坐标）。 */
  root: () => HTMLElement | null
}

export type CanvasPresenceApi = {
  /** 他人光标。 */
  peers: Ref<CanvasPeer[]>
  /** 是否已经连上协同通道。 */
  connected: Ref<boolean>
  /** 鼠标移动时调用：把光标上报给房间。 */
  trackPointer: (event: MouseEvent) => void
  /** 主动断开（例如只读分享页）。 */
  stop: () => void
}

export function useCanvasPresence(options: UseCanvasPresenceOptions): CanvasPresenceApi {
  const auth = useAuthStore()
  const peers = ref<CanvasPeer[]>([])
  const connected = ref(false)
  let session: LiveCollabSession | null = null
  let ydoc: ReturnType<typeof createCollabYDoc> | null = null
  let lastSentAt = 0
  let stopped = false

  function currentUser() {
    const user = auth.user
    const name = (user?.displayName || user?.email || '协作者').trim() || '协作者'
    const id = user?.id || 'anon'
    return { name, id, color: collabCaretColor(id) }
  }

  function refreshPeers() {
    if (!session) {
      peers.value = []
      return
    }
    peers.value = canvasPeersFromStates(
      session.awareness.getStates() as Map<number, unknown>,
      session.awareness.clientID,
      collabCaretColor,
    )
  }

  function stop() {
    stopped = true
    connected.value = false
    peers.value = []
    try {
      session?.stop()
    } catch {
      /* ignore */
    }
    session = null
    try {
      ydoc?.destroy()
    } catch {
      /* ignore */
    }
    ydoc = null
  }

  async function connect(documentId: string) {
    const token = getToken()
    if (!token || stopped) return
    const doc = createCollabYDoc()
    ydoc = doc
    const live = new LiveCollabSession({
      documentId,
      token,
      ticketProvider: async () => (await requestCollabTicket(documentId)).ticket,
      ydoc: doc,
      user: currentUser(),
      // presence 是可选增强，连不上也不影响画布本身。
      onError: () => {
        connected.value = false
      },
      onRevoked: () => {
        connected.value = false
      },
    })
    live.awareness.on('update', refreshPeers)
    try {
      await live.start()
      if (stopped) {
        live.stop()
        return
      }
      session = live
      connected.value = true
      refreshPeers()
    } catch {
      try {
        live.stop()
      } catch {
        /* ignore */
      }
      if (session === null) connected.value = false
    }
  }

  watch(
    () => options.documentId(),
    (id) => {
      stop()
      stopped = false
      if (id) void connect(id)
    },
    { immediate: true },
  )

  /** 鼠标移动 → 节流 → 写进 awareness。 */
  function trackPointer(event: MouseEvent) {
    if (!session || !connected.value) return
    const el = options.root()
    if (!el) return
    const now = Date.now()
    if (now - lastSentAt < CANVAS_CURSOR_THROTTLE_MS) return
    lastSentAt = now
    const zoom = options.zoom()
    const rect = el.getBoundingClientRect()
    const point = canvasCursorFromPointer(event.clientX, event.clientY, rect, zoom)
    session.awareness.setLocalStateField('canvas', {
      x: Math.round(point.x * 10) / 10,
      y: Math.round(point.y * 10) / 10,
      blockId: pickCanvasBlockId(event.target),
      zoom,
      at: now,
    })
  }

  onBeforeUnmount(stop)

  return { peers, connected, trackPointer, stop }
}

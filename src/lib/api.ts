import { useEffect, useState } from "react"

import { readNodesSnapshot, recordNodesSnapshot } from "./admin.ts"
import {
  mergeKomariNodes,
  transformLoadRecords,
  transformPingRecords,
  uuidOfId,
  type KomariLiveRecord,
  type KomariLoadRecord,
  type KomariNodeBasic,
  type KomariPingRecord,
  type KomariPingTask,
} from "./komari.ts"
import { whenStill } from "./still.ts"

export type Metrics = {
  uptime: number
  cpu: number
  load: [number, number, number]
  mem_total: number
  mem_used: number
  swap_total: number
  swap_used: number
  disk_total: number
  disk_used: number
  net_rx: number
  net_tx: number
  total_rx: number
  total_tx: number
  month_rx: number
  month_tx: number
  tcp: number
  udp: number
  procs: number
}

export type Node = {
  id: number
  /** Komari 节点原始 UUID */
  uuid?: string
  name: string
  sort: number
  public: boolean
  online: boolean
  /** ISO 3166-1 alpha-2, or empty when the hub could not locate the address. */
  country: string
  /** Set by the operator; empty is ungrouped. Absent from a hub predating groups. */
  group?: string
  /** One line the operator wrote for visitors, plain text; empty for none. Absent on older hubs. */
  public_remark?: string
  last_seen: number
  /** Seconds since `last_seen` on the hub's clock, null for a node never seen. Absent on older hubs. */
  last_seen_ago?: number | null
  metrics: Metrics | null
  os: string
  kernel: string
  arch: string
  virt: string
  cpu_name: string
  cpu_cores: number
  mem_total: number
  swap_total: number
  disk_total: number
  agent_version: string
  price: number
  currency: string
  billing_cycle: string
  expires_at: string | null
  /**
   * Days until `expires_at` on the hub's calendar, negative once past, null
   * without a date. Absent on older hubs.
   */
  expires_in?: number | null
  traffic_limit: number
  traffic_mode: string
  traffic_reset_day: number
  /** Byte base the plan meters traffic in: 1000 (decimal) or 1024 (binary). Absent on hubs before 1.5.3. */
  traffic_base?: number
  total_rx: number
  total_tx: number
  month_rx: number
  month_tx: number
  /** This period's usage as the plan meters it (`traffic_mode`). Absent on older hubs. */
  month_used?: number
  month_start: string
  day_rx: number
  day_tx: number
  /** Panel only. */
  hostname?: string
  ip?: string
  remark?: string
}

/** Every group in use, in the order of the first node carrying it: the operator's node order decides the tab order. */
export function groupsOf(nodes: Pick<Node, "group">[]): string[] {
  return [...new Set(nodes.map((n) => n.group ?? "").filter(Boolean))]
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function failure(res: Response): Promise<ApiError> {
  const ct = res.headers.get("content-type") ?? ""
  let text = ""
  if (ct.startsWith("text/plain")) {
    text = (await res.text()).trim()
  } else if (ct.includes("application/json")) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null
    if (body?.message) text = body.message
  }
  return new ApiError(
    res.status,
    text || (res.status >= 500 ? `服务暂时无法访问（HTTP ${res.status}），稍后再试` : `请求被拦截（HTTP ${res.status}），稍后再试`),
  )
}

const TIMEOUT = 20_000
const RETRIES = 6

export async function api<T>(path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`/api${path}`, {
        credentials: "same-origin",
        signal: AbortSignal.timeout(TIMEOUT),
      })
      if (!res.ok) throw await failure(res)
      if (res.status === 204) return undefined as T
      return await res.json().catch((e) => {
        throw e instanceof SyntaxError ? new ApiError(res.status, "收到的不是状态数据，稍后再试") : e
      })
    } catch (e) {
      if (e instanceof ApiError) throw e
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")
      if (!timedOut || attempt === RETRIES) {
        throw new ApiError(0, "网络连接失败，稍后再试")
      }
    }
  }
}

/** 解包 Komari 标准 `{ status, message, data }` 响应 */
type KomariEnvelope<T> = { status?: string; message?: string; data?: T }

export async function komariGet<T>(path: string): Promise<T> {
  const res = await api<KomariEnvelope<T> | T>(path)
  if (res && typeof res === "object" && "data" in res && "status" in res) {
    const env = res as KomariEnvelope<T>
    if (env.status === "error") throw new ApiError(500, env.message || "接口返回错误")
    return env.data as T
  }
  return res as T
}

export type KomariPublicInfo = {
  sitename?: string
  description?: string
  private_site?: boolean
  metric_retention_days?: number
  oauth_enable?: boolean
  theme?: string
  theme_settings?: Record<string, unknown> | string | null
}

let publicInfoPending: { at: number; promise: Promise<KomariPublicInfo> } | null = null

/** 复用首屏并发的 `/api/public` 请求，避免 `loadMe` 与 `loadConfig` 重复拉取。 */
export function getPublicInfo(force = false): Promise<KomariPublicInfo> {
  const now = Date.now()
  if (!force && publicInfoPending && now - publicInfoPending.at < 5000) {
    return publicInfoPending.promise
  }
  const promise = komariGet<KomariPublicInfo>("/public").catch((e) => {
    if (publicInfoPending?.promise === promise) publicInfoPending = null
    throw e
  })
  publicInfoPending = { at: now, promise }
  return promise
}

/** 通过 Komari JSON-RPC2 POST 接口调用（用作 WebSocket 降级） */
async function komariRpc<T>(method: string, params?: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/rpc2", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, ...(params ? { params } : {}) }),
    signal: AbortSignal.timeout(TIMEOUT),
  })
  if (!res.ok) throw await failure(res)
  const json = (await res.json()) as { result?: T; error?: { code?: number; message?: string } }
  if (json.error) throw new ApiError(json.error.code === -32001 ? 401 : 500, json.error.message || "RPC 请求失败")
  return json.result as T
}

export const SPEED_WINDOW = 10 * 60_000
type Speeds = Map<number, { rx: number; tx: number }>
export const speedHistory: { at: number; speeds: Speeds }[] = []

function trimSpeeds(now: number) {
  while (speedHistory.length && speedHistory[0].at < now - SPEED_WINDOW) speedHistory.shift()
}

export function sample(nodes: Node[], at = Date.now()) {
  const speeds: Speeds = new Map()
  for (const n of nodes) {
    if (n.online && n.metrics) speeds.set(n.id, { rx: n.metrics.net_rx, tx: n.metrics.net_tx })
  }
  speedHistory.push({ at, speeds })
  trimSpeeds(at)
}

/** The throughput line of the nodes `ids`: their sum in each entry kept, with its time. */
export function throughput(ids: Iterable<number>): { at: number; rx: number; tx: number }[] {
  const wanted = [...ids]
  return speedHistory.map(({ at, speeds }) => {
    const total = { at, rx: 0, tx: 0 }
    for (const id of wanted) {
      const speed = speeds.get(id)
      if (speed) {
        total.rx += speed.rx
        total.tx += speed.tx
      }
    }
    return total
  })
}

// ---------------------------------------------------------------------------
// Komari Ping 任务列表缓存（用于补全探针名称）
// ---------------------------------------------------------------------------
let pingTasksCache: { at: number; tasks: KomariPingTask[] } | null = null
async function getPublicPingTasks(): Promise<KomariPingTask[]> {
  if (pingTasksCache && Date.now() - pingTasksCache.at < 120_000) return pingTasksCache.tasks
  try {
    const list = await komariGet<KomariPingTask[]>("/task/ping")
    const tasks = Array.isArray(list) ? list : []
    pingTasksCache = { at: Date.now(), tasks }
    return tasks
  } catch {
    return pingTasksCache?.tasks ?? []
  }
}

/**
 * 将原主题的 `/nodes/{id}/metrics?...` 历史查询透明转译为 Komari 的
 * `/api/records/ping` 或 `/api/records/load`（并支持 `/api/recent/{uuid}` 兜底）。
 */
async function fetchKomariHistory(path: string): Promise<unknown> {
  const match = /^\/nodes\/(\d+)\/metrics(?:\?(.*))?$/.exec(path)
  if (!match) return api(path)

  const id = Number(match[1])
  const uuid = uuidOfId(id)
  if (!uuid) return { metrics: [], ping: [], probes: {} }

  const qs = new URLSearchParams(match[2] ?? "")
  const series = qs.get("series") ?? "metrics"
  const hours = Math.max(1, Number(qs.get("hours") ?? "6") || 6)
  const points = Math.max(20, Number(qs.get("points") ?? "120") || 120)

  if (series === "ping") {
    const data = await komariGet<{
      records?: KomariPingRecord[]
      tasks?: KomariPingTask[]
    }>(`/records/ping?uuid=${encodeURIComponent(uuid)}&hours=${hours}`)
    const records = Array.isArray(data?.records) ? data.records : []
    const tasks = Array.isArray(data?.tasks) && data.tasks.length > 0 ? data.tasks : await getPublicPingTasks()
    return transformPingRecords(records, tasks, hours, points)
  }

  // 资源历史负载
  let records: KomariLoadRecord[] = []
  try {
    const data = await komariGet<{ records?: KomariLoadRecord[] } | KomariLoadRecord[]>(
      `/records/load?uuid=${encodeURIComponent(uuid)}&hours=${hours}`,
    )
    records = Array.isArray(data) ? data : Array.isArray(data?.records) ? data.records : []
  } catch {
    records = []
  }

  // 1 小时内若 load 记录为空，尝试拉取 /api/recent/{uuid} 兜底
  if (records.length === 0 && hours <= 1) {
    try {
      const recent = await komariGet<KomariLoadRecord[]>(`/recent/${encodeURIComponent(uuid)}`)
      if (Array.isArray(recent)) records = recent
    } catch {
      // ignore fallback error
    }
  }

  return transformLoadRecords(records, points)
}

const HISTORY_AT_ONCE = 2
const historyQueue: (() => void)[] = []
let historyRunning = 0
function historyPump() {
  while (historyRunning < HISTORY_AT_ONCE && historyQueue.length) {
    historyRunning++
    historyQueue.shift()!()
  }
}

export function history<T>(path: string, priority = false, attempt = 0): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      const req = /^\/nodes\/\d+\/metrics/.test(path) ? (fetchKomariHistory(path) as Promise<T>) : api<T>(path)
      req
        .then(resolve, (e: unknown) => {
          if (e instanceof ApiError && e.status === 503 && attempt < 3) {
            setTimeout(() => history<T>(path, priority, attempt + 1).then(resolve, reject), 1500 * (attempt + 1))
          } else reject(e)
        })
        .finally(() => {
          historyRunning--
          historyPump()
        })
    }
    if (priority) historyQueue.unshift(run)
    else historyQueue.push(run)
    historyPump()
  })
}

/** A malformed report must not remove every other node from the page. */
export function safeNodes(nodes: Node[]): Node[] {
  const number = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0
  const fields = ["uptime", "cpu", "mem_total", "mem_used", "swap_total", "swap_used", "disk_total", "disk_used",
    "net_rx", "net_tx", "total_rx", "total_tx", "month_rx", "month_tx", "tcp", "udp", "procs"] as const
  return nodes.map((node) => {
    const m = node.metrics
    return !m || (fields.every((key) => number(m[key])) && Array.isArray(m.load) && m.load.length === 3 && m.load.every(number))
      ? node : { ...node, metrics: null }
  })
}

function same(a: unknown, b: unknown, depth = 2): boolean {
  if (Object.is(a, b)) return true
  if (!depth || typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], depth - 1))
}

export function reuseNodes(previous: Map<number, Node>, next: Node[]): Node[] {
  return next.map((node) => {
    const old = previous.get(node.id)
    return old && same(old, node) ? old : node
  })
}

/**
 * Komari 实时节点列表 Hook：
 * 1. 通过 `GET /api/nodes` 获取静态节点列表（每 60 秒自动刷新一次）；
 * 2. 通过 WebSocket `/api/clients` 每 2 秒发送 `"get"` 拉取在线状态与实时指标；
 * 3. 若 WebSocket 不可用，自动降级为 HTTP POST `/api/rpc2` (`common:getNodesLatestStatus`) 轮询。
 */
export function useNodes() {
  const [nodes, setNodes] = useState<Node[] | null>(() => {
    const cached = readNodesSnapshot<Node>()
    if (!cached) return null
    const safe = safeNodes(cached)
    if (speedHistory.length === 0) sample(safe)
    return safe
  })
  const [error, setError] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)

  useEffect(() => {
    let socket: WebSocket | null = null
    let wsTick: ReturnType<typeof setInterval> | null = null
    let poll: ReturnType<typeof setInterval> | null = null
    let metaTick: ReturnType<typeof setInterval> | null = null
    let retry: ReturnType<typeof setTimeout> | null = null
    let silent: ReturnType<typeof setTimeout> | null = null

    let basics: KomariNodeBasic[] | null = null
    let onlineUuids = new Set<string>()
    let liveMap: Record<string, KomariLiveRecord> = {}
    let previous = new Map<number, Node>()

    let saved = false
    let unsaved: { nodes: Node[] } | null = null
    const record = (list: Node[]) => {
      if (saved) {
        unsaved = { nodes: list }
        return
      }
      saved = true
      recordNodesSnapshot(list)
    }
    const save = () => {
      if (unsaved) recordNodesSnapshot(unsaved.nodes)
      unsaved = null
    }

    let epoch = 0
    const emit = () => {
      if (!basics) return
      const merged = mergeKomariNodes(basics, onlineUuids, liveMap)
      const safe = reuseNodes(previous, safeNodes(merged))
      previous = new Map(safe.map((n) => [n.id, n]))
      sample(safe, Date.now())
      record(safe)
      const started = epoch
      whenStill("nodes", () => {
        if (started !== epoch) return
        setNodes(safe)
        setError(null)
        setClosed(false)
      })
    }

    const fetchBasics = async () => {
      const started = epoch
      try {
        const list = await komariGet<KomariNodeBasic[]>("/nodes")
        if (started !== epoch) return
        basics = Array.isArray(list) ? list : []
        emit()
      } catch (e) {
        if (started !== epoch) return
        const err = e as Error
        if (err instanceof ApiError && err.status === 401) {
          setClosed(true)
          setError(err.message)
          return
        }
        if (!(err instanceof ApiError && err.status === 0 && socket && socket.readyState === WebSocket.OPEN)) {
          setError(err.message)
        }
      }
    }

    let pollSequence = 0
    let lastApplied = 0
    const stopPolling = () => {
      if (poll !== null) clearInterval(poll)
      poll = null
      lastApplied = pollSequence // Invalidate all in-flight requests, even if polling restarts.
    }

    const fetchLiveFallback = async () => {
      const sequence = ++pollSequence
      try {
        const result = await komariRpc<Record<string, KomariLiveRecord & { client?: string }>>("common:getNodesLatestStatus")
        if (sequence <= lastApplied || !result || typeof result !== "object") return
        const nextOnline = new Set<string>()
        const nextLive: Record<string, KomariLiveRecord> = {}
        for (const [uuid, rec] of Object.entries(result)) {
          if (rec?.online) nextOnline.add(uuid)
          nextLive[uuid] = rec
        }
        lastApplied = sequence
        onlineUuids = nextOnline
        liveMap = nextLive
        emit()
      } catch (e) {
        if (sequence <= lastApplied) return
        if (e instanceof ApiError && e.status === 401) {
          lastApplied = sequence
          setClosed(true)
        }
      }
    }

    const wsUrl = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/clients`

    const disconnect = () => {
      if (socket) {
        socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null
        if (socket.readyState !== WebSocket.CLOSED) socket.close()
        socket = null
      }
      if (wsTick !== null) clearInterval(wsTick)
      if (silent !== null) clearTimeout(silent)
      wsTick = silent = null
    }

    const fallback = () => {
      if (poll === null) {
        poll = setInterval(fetchLiveFallback, 3000)
        void fetchLiveFallback()
      }
      retry ??= setTimeout(() => {
        retry = null
        connect()
      }, 5000)
    }

    const connect = () => {
      let opened: WebSocket
      try {
        opened = new WebSocket(wsUrl)
      } catch {
        fallback()
        return
      }
      socket = opened

      const watch = () => {
        if (silent !== null) clearTimeout(silent)
        silent = setTimeout(() => {
          setError("实时数据中断，正在重新连接")
          // Ensure HTTP fallback polling is active even on initial/post-recovery silence.
          if (poll === null) {
            poll = setInterval(fetchLiveFallback, 3000)
            void fetchLiveFallback()
          }
          // Rebuild only the socket. HTTP polling stays live until a snapshot arrives.
          disconnect()
          connect()
        }, 12_000)
      }
      watch()

      const requestSnapshot = () => {
        if (opened.readyState === WebSocket.OPEN) {
          try {
            opened.send("get")
          } catch {
            // ignore send error; onclose will handle reconnect
          }
        }
      }

      opened.onopen = () => {
        requestSnapshot()
        if (wsTick !== null) clearInterval(wsTick)
        wsTick = setInterval(requestSnapshot, 2000)
      }

      opened.onmessage = (event) => {
        if (opened.readyState !== WebSocket.OPEN) return
        try {
          const parsed = JSON.parse(String(event.data)) as {
            status?: string
            data?: { online?: string[]; data?: Record<string, KomariLiveRecord> }
          }
          const payload = parsed?.data
          if (parsed?.status === "error" || !Array.isArray(payload?.online)) return
          if (!payload.online.every((uuid) => typeof uuid === "string")) return
          if (!payload.data || typeof payload.data !== "object" || Array.isArray(payload.data)) return
          watch()
          onlineUuids = new Set(payload.online)
          liveMap = payload.data
          emit()
          stopPolling()
        } catch (e) {
          console.warn("komari ws frame dropped:", e)
        }
      }

      opened.onerror = () => opened.close()
      opened.onclose = () => {
        disconnect()
        fallback()
      }
    }

    const pause = () => {
      save()
      epoch++
      disconnect()
      stopPolling()
      if (metaTick !== null) clearInterval(metaTick)
      if (retry !== null) clearTimeout(retry)
      metaTick = retry = null
    }

    const resume = () => {
      pause()
      void fetchBasics()
      metaTick = setInterval(fetchBasics, 60_000)
      connect()
    }

    const visibility = () => {
      if (document.hidden) pause()
      else if (metaTick === null) resume()
    }
    document.addEventListener("visibilitychange", visibility)
    addEventListener("pagehide", pause)
    addEventListener("pageshow", visibility)
    visibility()

    return () => {
      document.removeEventListener("visibilitychange", visibility)
      removeEventListener("pagehide", pause)
      removeEventListener("pageshow", visibility)
      pause()
    }
  }, [])

  return { nodes, error, closed }
}

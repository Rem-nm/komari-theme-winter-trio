import type { Metrics, Node } from "./api.ts"

/** Komari `/api/nodes` 返回的单个节点基础信息 */
export type KomariNodeBasic = {
  uuid: string
  name?: string
  cpu_name?: string
  virtualization?: string
  arch?: string
  cpu_cores?: number
  os?: string
  kernel_version?: string
  gpu_name?: string
  region?: string
  mem_total?: number
  swap_total?: number
  disk_total?: number
  version?: string
  weight?: number
  price?: number
  billing_cycle?: number
  auto_renewal?: boolean
  currency?: string
  group?: string
  tags?: string
  public_remark?: string
  remark?: string
  traffic_limit?: number
  traffic_limit_type?: string
  expired_at?: string | null
  created_at?: string
  updated_at?: string
  hidden?: boolean
  ipv4?: string
  ipv6?: string
}

/** Komari `/api/clients` WebSocket 推送或 `common:getNodesLatestStatus` 返回的单节点实时记录 */
export type KomariLiveRecord = {
  // WebSocket `/api/clients` 嵌套格式
  cpu?: number | { usage?: number }
  ram?: number | { total?: number; used?: number }
  swap?: number | { total?: number; used?: number }
  disk?: number | { total?: number; used?: number }
  load?: number | { load1?: number; load5?: number; load15?: number }
  load5?: number
  load15?: number
  network?: { up?: number; down?: number; totalUp?: number; totalDown?: number }
  connections?: number | { tcp?: number; udp?: number }
  connections_udp?: number
  net_in?: number
  net_out?: number
  net_total_up?: number
  net_total_down?: number
  net_total_in?: number
  net_total_out?: number
  uptime?: number
  process?: number
  updated_at?: string
  time?: string
  online?: boolean
}

export type KomariLoadRecord = {
  client?: string
  time?: string
  updated_at?: string
  cpu?: number | { usage?: number }
  ram?: number | { used?: number }
  swap?: number | { used?: number }
  disk?: number | { used?: number }
  net_in?: number
  net_out?: number
  network?: { up?: number; down?: number }
  connections?: number | { tcp?: number; udp?: number }
  connections_udp?: number
  connections_tcp?: number
  process?: number
}

export type KomariPingTask = {
  id: number
  name?: string
  loss?: number
  clients?: string[]
}

export type KomariPingRecord = {
  task_id: number
  time: string
  value: number
  client?: string
}

// ---------------------------------------------------------------------------
// 稳定的 UUID <-> 数字 ID 映射（保证所有既有组件中的 number ID 零侵入）
// ---------------------------------------------------------------------------
const uuidToId = new Map<string, number>()
const idToUuid = new Map<number, string>()

function hashUuid(uuid: string): number {
  let h = 2166136261
  for (let i = 0; i < uuid.length; i++) {
    h ^= uuid.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  // 保持在正安全整数范围内（1 ~ 2_147_483_647）
  return (h >>> 1) || 1
}

export function idOfUuid(uuid: string): number {
  const existing = uuidToId.get(uuid)
  if (existing !== undefined) return existing
  let id = hashUuid(uuid)
  while (idToUuid.has(id) && idToUuid.get(id) !== uuid) {
    id = id >= 2_147_483_647 ? 1 : id + 1
  }
  uuidToId.set(uuid, id)
  idToUuid.set(id, uuid)
  return id
}

export function uuidOfId(id: number): string | undefined {
  return idToUuid.get(id)
}

// ---------------------------------------------------------------------------
// 国家/地区 Emoji 旗帜 -> ISO 3166-1 alpha-2 代码
// ---------------------------------------------------------------------------
export function regionToIso(region: string | undefined | null): string {
  if (!region) return ""
  const trimmed = region.trim()
  if (!trimmed) return ""
  // 已经是两位字母代码（如 "US"、"HK"）
  if (/^[A-Za-z]{2}$/.test(trimmed)) return trimmed.toUpperCase()
  // 国旗 Emoji 由两个 Regional Indicator Symbol（U+1F1E6 ~ U+1F1FF）组成
  const cps = Array.from(trimmed).map((ch) => ch.codePointAt(0) ?? 0)
  for (let i = 0; i < cps.length - 1; i++) {
    const a = cps[i]
    const b = cps[i + 1]
    if (a >= 0x1f1e6 && a <= 0x1f1ff && b >= 0x1f1e6 && b <= 0x1f1ff) {
      return String.fromCharCode(65 + (a - 0x1f1e6), 65 + (b - 0x1f1e6))
    }
  }
  // 兼容类似 "US-West" 开头
  const prefix = /^([A-Za-z]{2})[\s_-]/.exec(trimmed)
  if (prefix) return prefix[1].toUpperCase()
  return ""
}

// ---------------------------------------------------------------------------
// 货币符号 -> ISO 4217 货币代码
// ---------------------------------------------------------------------------
const CURRENCY_SYMBOLS: Record<string, string> = {
  "¥": "CNY",
  "￥": "CNY",
  "RMB": "CNY",
  "CN¥": "CNY",
  "$": "USD",
  "US$": "USD",
  "€": "EUR",
  "£": "GBP",
  "HK$": "HKD",
  "C$": "CAD",
  "CA$": "CAD",
  "A$": "AUD",
  "AU$": "AUD",
  "S$": "SGD",
  "SG$": "SGD",
  "NT$": "TWD",
  "₩": "KRW",
  "₽": "RUB",
  "₹": "INR",
  "CHF": "CHF",
  "JP¥": "JPY",
}

export function normalizeCurrency(raw: string | undefined | null): string {
  if (!raw) return "USD"
  const trimmed = raw.trim()
  if (!trimmed) return "USD"
  if (CURRENCY_SYMBOLS[trimmed]) return CURRENCY_SYMBOLS[trimmed]
  const upper = trimmed.toUpperCase()
  if (CURRENCY_SYMBOLS[upper]) return CURRENCY_SYMBOLS[upper]
  if (/^[A-Z]{3}$/.test(upper)) return upper
  return "USD"
}

// ---------------------------------------------------------------------------
// Komari 账单周期（天数） -> 原主题周期字符串
// ---------------------------------------------------------------------------
export function normalizeBillingCycle(days: number | string | undefined | null): string {
  if (typeof days === "string") {
    const trimmed = days.trim()
    if (!trimmed) return ""
    const n = Number(trimmed)
    if (!Number.isFinite(n)) return trimmed
    days = n
  }
  if (typeof days !== "number" || !Number.isFinite(days)) return ""
  if (days < 0) return "once"
  if (days === 0) return ""
  if (days >= 27 && days <= 32) return "monthly"
  if (days >= 88 && days <= 93) return "quarterly"
  if (days >= 178 && days <= 186) return "semiannual"
  if (days >= 360 && days <= 370) return "yearly"
  if (days >= 720 && days <= 740) return "biennial"
  if (days >= 1080 && days <= 1110) return "triennial"
  const months = Math.max(1, Math.round(days / 30.4375))
  return `${months}m`
}

// ---------------------------------------------------------------------------
// 日期 / 时间戳辅助
// ---------------------------------------------------------------------------
function toUnixSeconds(iso: string | undefined | null): number {
  if (!iso) return 0
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms) || ms <= 0) return 0
  return Math.floor(ms / 1000)
}

function normalizeExpiresAt(iso: string | undefined | null): { expires_at: string | null; expires_in: number | null } {
  if (!iso) return { expires_at: null, expires_in: null }
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return { expires_at: null, expires_in: null }
  const date = new Date(ms)
  const year = date.getUTCFullYear()
  // Komari 常见占位空时间（0001/1970）或永久/长期占位时间（如 2099/2226 年，超过 50 年）均视为无到期日
  const dayMs = 86_400_000
  const expires_in = Math.ceil((ms - Date.now()) / dayMs)
  if (year <= 1971 || year >= 2075 || expires_in > 18_250) return { expires_at: null, expires_in: null }
  const dateStr = iso.slice(0, 10)
  return { expires_at: dateStr, expires_in }
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0
}

function parseMetrics(rec: KomariLiveRecord | undefined, basic: KomariNodeBasic): Metrics | null {
  if (!rec) return null
  const cpu = typeof rec.cpu === "object" && rec.cpu !== null ? num(rec.cpu.usage) : num(rec.cpu)
  const mem_used = typeof rec.ram === "object" && rec.ram !== null ? num(rec.ram.used) : num(rec.ram)
  const mem_total = (typeof rec.ram === "object" && rec.ram !== null && num(rec.ram.total)) || num(basic.mem_total)
  const swap_used = typeof rec.swap === "object" && rec.swap !== null ? num(rec.swap.used) : num(rec.swap)
  const swap_total = (typeof rec.swap === "object" && rec.swap !== null && num(rec.swap.total)) || num(basic.swap_total)
  const disk_used = typeof rec.disk === "object" && rec.disk !== null ? num(rec.disk.used) : num(rec.disk)
  const disk_total = (typeof rec.disk === "object" && rec.disk !== null && num(rec.disk.total)) || num(basic.disk_total)

  const load1 = typeof rec.load === "object" && rec.load !== null ? num(rec.load.load1) : num(rec.load)
  const load5 = typeof rec.load === "object" && rec.load !== null ? num(rec.load.load5) : num(rec.load5)
  const load15 = typeof rec.load === "object" && rec.load !== null ? num(rec.load.load15) : num(rec.load15)

  const net_rx = rec.network ? num(rec.network.down) : num(rec.net_in)
  const net_tx = rec.network ? num(rec.network.up) : num(rec.net_out)
  const total_rx = rec.network ? num(rec.network.totalDown) : num(rec.net_total_down ?? rec.net_total_in)
  const total_tx = rec.network ? num(rec.network.totalUp) : num(rec.net_total_up ?? rec.net_total_out)

  const tcp = typeof rec.connections === "object" && rec.connections !== null ? num(rec.connections.tcp) : num(rec.connections)
  const udp = typeof rec.connections === "object" && rec.connections !== null ? num(rec.connections.udp) : num(rec.connections_udp)

  return {
    uptime: num(rec.uptime),
    cpu,
    load: [load1, load5, load15],
    mem_total,
    mem_used,
    swap_total,
    swap_used,
    disk_total,
    disk_used,
    net_rx,
    net_tx,
    total_rx,
    total_tx,
    month_rx: total_rx,
    month_tx: total_tx,
    tcp,
    udp,
    procs: num(rec.process),
  }
}

function calcMonthUsed(mode: string | undefined, rx: number, tx: number): number {
  switch (mode) {
    case "up":
      return tx
    case "down":
      return rx
    case "max":
      return Math.max(rx, tx)
    case "min":
      return Math.min(rx, tx)
    default:
      return rx + tx
  }
}

/** 将 Komari 节点列表与实时上报合并为 Winter Trio 的 `Node[]` */
export function mergeKomariNodes(
  basics: KomariNodeBasic[],
  onlineUuids: Set<string>,
  liveMap: Record<string, KomariLiveRecord>,
): Node[] {
  const nowSec = Math.floor(Date.now() / 1000)
  return basics.map((b) => {
    const id = idOfUuid(b.uuid)
    const live = liveMap[b.uuid]
    const online = onlineUuids.has(b.uuid) || live?.online === true
    const metrics = parseMetrics(live, b)
    const last_seen = toUnixSeconds(live?.updated_at ?? live?.time ?? b.updated_at)
    const last_seen_ago = last_seen > 0 ? Math.max(0, nowSec - last_seen) : null
    const { expires_at, expires_in } = normalizeExpiresAt(b.expired_at)
    const total_rx = metrics?.total_rx ?? 0
    const total_tx = metrics?.total_tx ?? 0
    const traffic_mode = b.traffic_limit_type || "sum"

    return {
      id,
      uuid: b.uuid,
      name: b.name || b.uuid.slice(0, 8),
      sort: typeof b.weight === "number" ? b.weight : 0,
      public: !b.hidden,
      online,
      country: regionToIso(b.region),
      group: b.group ?? "",
      public_remark: b.public_remark ?? "",
      last_seen,
      last_seen_ago,
      metrics,
      os: b.os ?? "",
      kernel: b.kernel_version ?? "",
      arch: b.arch ?? "",
      virt: b.virtualization ?? "",
      cpu_name: b.cpu_name ?? "",
      cpu_cores: num(b.cpu_cores),
      mem_total: num(b.mem_total),
      swap_total: num(b.swap_total),
      disk_total: num(b.disk_total),
      agent_version: b.version ?? "",
      price: typeof b.price === "number" && Number.isFinite(b.price) ? b.price : 0,
      currency: normalizeCurrency(b.currency),
      billing_cycle: normalizeBillingCycle(b.billing_cycle),
      expires_at,
      expires_in,
      traffic_limit: num(b.traffic_limit),
      traffic_mode,
      traffic_reset_day: 1,
      traffic_base: 1024,
      total_rx,
      total_tx,
      month_rx: total_rx,
      month_tx: total_tx,
      month_used: calcMonthUsed(traffic_mode, total_rx, total_tx),
      month_start: "",
      day_rx: 0,
      day_tx: 0,
      ip: b.ipv4 || b.ipv6 || undefined,
      remark: b.remark || undefined,
    }
  })
}

// ---------------------------------------------------------------------------
// Komari 历史负载记录 -> Winter Trio `History`
// ---------------------------------------------------------------------------
export function transformLoadRecords(records: KomariLoadRecord[], maxPoints: number) {
  const raw = records
    .map((r) => {
      const ts = toUnixSeconds(r.time ?? r.updated_at)
      if (!ts) return null
      const cpu = typeof r.cpu === "object" && r.cpu !== null ? num(r.cpu.usage) : num(r.cpu)
      const mem_used = typeof r.ram === "object" && r.ram !== null ? num(r.ram.used) : num(r.ram)
      const swap_used = typeof r.swap === "object" && r.swap !== null ? num(r.swap.used) : num(r.swap)
      const disk_used = typeof r.disk === "object" && r.disk !== null ? num(r.disk.used) : num(r.disk)
      const net_rx = r.network ? num(r.network.down) : num(r.net_in)
      const net_tx = r.network ? num(r.network.up) : num(r.net_out)
      const tcp = typeof r.connections === "object" && r.connections !== null
        ? num(r.connections.tcp)
        : num(r.connections_tcp ?? r.connections)
      const udp = typeof r.connections === "object" && r.connections !== null
        ? num(r.connections.udp)
        : num(r.connections_udp)
      const procs = num(r.process)
      return { ts, cpu, mem_used, swap_used, disk_used, net_rx, net_tx, tcp, udp, procs }
    })
    .filter((p): p is NonNullable<typeof p> => p !== null)
    .sort((a, b) => a.ts - b.ts)

  if (raw.length === 0) return { metrics: [], ping: [], probes: {} as Record<string, string> }

  // 均匀抽样到 maxPoints 以内，保持图表流畅
  const target = Math.max(20, maxPoints || 180)
  const stride = raw.length > target ? Math.ceil(raw.length / target) : 1
  const metrics = stride === 1 ? raw : raw.filter((_, idx) => idx % stride === 0 || idx === raw.length - 1)

  let step: number | undefined
  if (metrics.length >= 2) {
    const diffs: number[] = []
    for (let i = 1; i < Math.min(metrics.length, 20); i++) {
      const d = metrics[i].ts - metrics[i - 1].ts
      if (d > 0) diffs.push(d)
    }
    if (diffs.length) {
      diffs.sort((a, b) => a - b)
      step = diffs[Math.floor(diffs.length / 2)]
    }
  }

  return { metrics, ping: [], probes: {} as Record<string, string>, step }
}

// ---------------------------------------------------------------------------
// Komari Ping 记录 -> Winter Trio `PingData / History`
// ---------------------------------------------------------------------------
export function transformPingRecords(
  records: KomariPingRecord[],
  tasks: KomariPingTask[],
  hours: number,
  maxPoints: number,
) {
  const probes: Record<string, string> = {}
  const loss: Record<string, number> = {}
  for (const t of tasks) {
    probes[String(t.id)] = t.name || `Task #${t.id}`
    if (typeof t.loss === "number" && Number.isFinite(t.loss) && t.loss > 0) {
      loss[String(t.id)] = t.loss
    }
  }

  // 按 task_id 分组统计丢包并按时间桶聚合
  const byTask = new Map<number, { ts: number; val: number }[]>()
  for (const r of records) {
    const ts = toUnixSeconds(r.time)
    if (!ts) continue
    if (!probes[String(r.task_id)]) probes[String(r.task_id)] = `Task #${r.task_id}`
    let list = byTask.get(r.task_id)
    if (!list) byTask.set(r.task_id, (list = []))
    list.push({ ts, val: r.value })
  }

  const windowSec = Math.max(3600, hours * 3600)
  const bucketCount = Math.max(30, Math.min(maxPoints || 120, 240))
  const bucketSec = Math.max(30, Math.floor(windowSec / bucketCount))

  const ping: { task_id: number; ts: number; latency: number | null; band?: [number, number]; loss?: number }[] = []

  for (const [task_id, samples] of byTask) {
    samples.sort((a, b) => a.ts - b.ts)
    let totalCount = 0
    let lostCount = 0

    // 如果点数不多，直接逐点输出；点数多则按时间桶取中位数
    if (samples.length <= bucketCount) {
      for (const s of samples) {
        totalCount++
        const isLost = s.val < 0
        if (isLost) lostCount++
        ping.push({
          task_id,
          ts: s.ts,
          latency: isLost ? null : s.val,
          ...(isLost ? { loss: 100 } : {}),
        })
      }
    } else {
      const buckets = new Map<number, number[]>()
      for (const s of samples) {
        totalCount++
        if (s.val < 0) lostCount++
        const b = Math.floor(s.ts / bucketSec) * bucketSec
        let arr = buckets.get(b)
        if (!arr) buckets.set(b, (arr = []))
        arr.push(s.val)
      }
      for (const [ts, vals] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
        const ok = vals.filter((v) => v >= 0).sort((a, b) => a - b)
        const bucketLoss = ((vals.length - ok.length) / vals.length) * 100
        if (ok.length === 0) {
          ping.push({ task_id, ts, latency: null, loss: 100 })
        } else {
          const mid = ok[Math.floor(ok.length / 2)]
          const band: [number, number] | undefined = ok[0] !== ok[ok.length - 1] ? [ok[0], ok[ok.length - 1]] : undefined
          ping.push({
            task_id,
            ts,
            latency: mid,
            ...(band ? { band } : {}),
            ...(bucketLoss > 0 ? { loss: Number(bucketLoss.toFixed(1)) } : {}),
          })
        }
      }
    }

    if (loss[String(task_id)] === undefined && totalCount > 0 && lostCount > 0) {
      loss[String(task_id)] = Number(((lostCount / totalCount) * 100).toFixed(1))
    }
  }

  return { metrics: [], ping, probes, loss, step: bucketSec }
}

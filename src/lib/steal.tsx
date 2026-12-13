import { createContext, memo, useContext, useEffect, useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"

export type StealLevel = "ok" | "warn" | "high"

export type StealNodeSummary = {
  uuid: string
  name: string
  steal_pct: number
  total_used_pct: number
  steal_of_active_pct: number
  boot_steal_pct: number
  boot_steal_of_active_pct: number
  cores: number
  level: StealLevel
  stale: boolean
  updated_at: string
  avg_1h: number
  max_1h: number
  avg_24h: number
  max_24h: number
  samples_24h: number
}

type StealSummaryResponse = {
  schemaVersion: number
  pluginVersion?: string
  generatedAt?: string
  nodes: Record<string, StealNodeSummary>
}

export type StealHistoryPoint = {
  ts: number
  steal_pct: number
  steal_max: number
  active_pct: number
  cpu_pct: number
}

export type StealHistoryResponse = {
  schemaVersion: number
  uuid: string
  hours: number
  count: number
  stats: {
    avg: number
    max: number
    min: number
    latest: number | null
  }
  points: StealHistoryPoint[]
}

type StealState = {
  available: boolean
  nodes: Record<string, StealNodeSummary>
}

const EMPTY_STATE: StealState = { available: false, nodes: {} }
const StealContext = createContext<StealState>(EMPTY_STATE)

const SUMMARY_URL = "/api/plugin/cpu-steal/v1/summary"
const HISTORY_URL = "/api/plugin/cpu-steal/v1/history"
const POLL_MS = 15_000

function isValidSummary(data: unknown): data is StealSummaryResponse {
  if (!data || typeof data !== "object") return false
  const obj = data as Record<string, unknown>
  return obj.schemaVersion === 1 && obj.nodes !== null && typeof obj.nodes === "object" && !Array.isArray(obj.nodes)
}

/**
 * Probes `/api/plugin/cpu-steal/v1/summary` once. When the plugin is absent
 * (404 / non-JSON SPA fallback / schema mismatch), stays silently disabled
 * with zero further polling and zero UI trace.
 */
export function StealProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [state, setState] = useState<StealState>(EMPTY_STATE)

  useEffect(() => {
    if (!enabled) return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let pluginMissing = false

    const schedule = (delay: number) => {
      if (cancelled || pluginMissing) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        void poll()
      }, delay)
    }

    const poll = async () => {
      if (cancelled || pluginMissing) return
      if (typeof document !== "undefined" && document.hidden) {
        schedule(POLL_MS)
        return
      }
      try {
        const res = await fetch(SUMMARY_URL, {
          credentials: "same-origin",
          signal: AbortSignal.timeout(8_000),
        })
        if (cancelled) return
        if (res.status === 404 || res.status === 405 || res.status === 501) {
          pluginMissing = true
          setState(EMPTY_STATE)
          return
        }
        const ct = res.headers.get("content-type") ?? ""
        if (!res.ok) {
          // Reverse-proxy 502/503/504 HTML error pages during restart must retry, not permanently disable ST
          schedule(POLL_MS * 2)
          return
        }
        if (!ct.includes("application/json")) {
          // Komari SPA fallback returns HTTP 200 text/html when a plugin route does not exist
          if (ct.includes("text/html")) {
            pluginMissing = true
            setState(EMPTY_STATE)
            return
          }
          schedule(POLL_MS * 2)
          return
        }
        const json: unknown = await res.json().catch(() => null)
        if (cancelled) return
        if (!isValidSummary(json)) {
          pluginMissing = true
          setState(EMPTY_STATE)
          return
        }
        setState({ available: true, nodes: json.nodes })
        schedule(POLL_MS)
      } catch {
        if (!cancelled && !pluginMissing) schedule(POLL_MS * 2)
      }
    }

    const onVisible = () => {
      if (!document.hidden && !pluginMissing && !cancelled) {
        void poll()
      }
    }

    void poll()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [enabled])

  return <StealContext.Provider value={enabled ? state : EMPTY_STATE}>{children}</StealContext.Provider>
}

export function useStealAvailable(): boolean {
  return useContext(StealContext).available
}

export function useNodeSteal(uuid: string | undefined): StealNodeSummary | null {
  const { available, nodes } = useContext(StealContext)
  if (!available || !uuid) return null
  const item = nodes[uuid]
  if (!item || item.stale) return null
  return item
}

export async function fetchStealHistory(
  uuid: string,
  hours: number,
  maxPoints = 240,
  signal?: AbortSignal,
): Promise<StealHistoryResponse | null> {
  try {
    const params = new URLSearchParams({
      uuid,
      hours: String(Math.max(1, Math.min(720, Math.round(hours)))),
      maxPoints: String(Math.max(20, Math.min(600, Math.round(maxPoints)))),
    })
    const res = await fetch(`${HISTORY_URL}?${params.toString()}`, {
      credentials: "same-origin",
      signal,
    })
    if (!res.ok) return null
    const ct = res.headers.get("content-type") ?? ""
    if (!ct.includes("application/json")) return null
    const data = (await res.json()) as StealHistoryResponse
    if (!data || data.schemaVersion !== 1 || !Array.isArray(data.points)) return null
    return data
  } catch {
    return null
  }
}

export function formatStealNum(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return "0%"
  if (v < 10) return `${v.toFixed(1)}%`
  return `${Math.round(v)}%`
}

export function stealTip(s: StealNodeSummary): string {
  const parts = [`CPU 抢占 (ST) ${s.steal_pct.toFixed(2)}%`]
  if (s.total_used_pct >= 1) parts.push(`活跃占比 ${s.steal_of_active_pct.toFixed(1)}%`)
  parts.push(`开机累计 ${s.boot_steal_pct.toFixed(2)}%`)
  if (s.samples_24h > 0) parts.push(`24h 峰值 ${s.max_24h.toFixed(2)}%`)
  return parts.join(" · ")
}

/**
 * Compact ink-wash ST readout for outer node cards and headers.
 * Renders nothing when steal data is absent so existing layout stays untouched.
 */
export const StealBadge = memo(function StealBadge({ steal, className }: {
  steal: StealNodeSummary
  className?: string
}) {
  const tone =
    steal.level === "high"
      ? "border-hot/40 bg-hot/10 text-hot"
      : steal.level === "warn"
        ? "border-warn/40 bg-warn/10 text-warn"
        : "border-border/75 bg-muted/45 text-muted-foreground"

  return (
    <span
      data-tip={stealTip(steal)}
      className={cn(
        "tnum inline-flex shrink-0 items-center gap-1 rounded-[4px] border px-1.5 py-[2px] text-[10.5px] leading-none font-medium tracking-tight",
        tone,
        className,
      )}
    >
      <span className="opacity-70">ST</span>
      <span>{formatStealNum(steal.steal_pct)}</span>
    </span>
  )
})

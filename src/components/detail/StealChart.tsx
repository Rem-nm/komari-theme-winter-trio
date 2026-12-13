import { memo, useEffect, useMemo, useState } from "react"

import { axisTop, clockFor } from "@/lib/format"
import {
  fetchStealHistory,
  useNodeSteal,
  useStealAvailable,
  type StealHistoryResponse,
  type StealNodeSummary,
} from "@/lib/steal"
import { axisWidth, Panel, pct, ReadoutLine, timeAxis } from "./chart"
import { Plot, type Row, type Series, type ValueAxis } from "./Plot"

const SYNC = "node-resources"

const num = (v: unknown) => (typeof v === "number" ? v : undefined)

const stealReadoutText = (r: Row) => {
  const st = num(r.steal_pct)
  if (st === undefined) return "无数据"
  const top = num(r.steal_max)
  const act = num(r.active_pct)
  const parts = [`CPU 抢占 (ST) ${pct(st.toFixed(2))}`]
  if (top !== undefined && top > st + 0.01) parts.push(`峰值 ${pct(top.toFixed(2))}`)
  if (act !== undefined && act > 0) parts.push(`活跃占比 ${pct(act.toFixed(1))}`)
  return parts.join(" · ")
}

const percentTick = (v: number) => pct(v % 1 === 0 ? v : v.toFixed(1))

function stealAxis(maxVal: number, narrow: boolean): ValueAxis {
  const top = axisTop(maxVal, 5, 100)
  const step = top / 4
  const ticks = [0, step, step * 2, step * 3, top]
  return {
    domain: [0, top],
    ticks,
    format: percentTick,
    width: axisWidth(narrow),
  }
}

export type StealChartState = {
  history: StealHistoryResponse | null
  live: StealNodeSummary | null
}

/**
 * Fetches and polls per-node CPU Steal history while the `cpu-steal` plugin is
 * active. Pauses polling while the tab is hidden and refreshes on return.
 */
export function useStealHistory(uuid: string | undefined, hours: number, narrow: boolean): StealChartState {
  const available = useStealAvailable()
  const live = useNodeSteal(uuid)
  const [data, setData] = useState<StealHistoryResponse | null>(null)

  useEffect(() => {
    if (!available || !uuid) return
    const ac = new AbortController()
    let alive = true
    const maxPts = narrow ? 120 : 240

    const load = () => {
      if (typeof document !== "undefined" && document.hidden) return
      void fetchStealHistory(uuid, hours, maxPts, ac.signal).then((res) => {
        if (alive && res) setData(res)
      })
    }

    const onVisible = () => {
      if (!document.hidden && alive) load()
    }

    load()
    const timer = setInterval(load, 30_000)
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      alive = false
      ac.abort()
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [available, uuid, hours, narrow])

  const history = available && uuid && data?.uuid === uuid && data.points.length > 0 ? data : null
  const activeLive = available ? live : null
  return useMemo(() => ({ history, live: activeLive }), [history, activeLive])
}

/**
 * Standalone CPU Steal (ST) panel that lives inside the ResourceCharts 2-column grid
 * right beside the other resource panels (zero orphan whitespace).
 */
export const StealPanel = memo(function StealPanel({
  data,
  live,
  hours,
  plot,
  narrow,
  spanFull = false,
}: {
  data: StealHistoryResponse
  live: StealNodeSummary | null
  hours: number
  plot: number
  narrow: boolean
  spanFull?: boolean
}) {
  const [activeRow, setActiveRow] = useState<Row | null>(null)

  const { rows, time, value, solo, title } = useMemo(() => {
    const pts = data.points
    const isSingle = pts.length === 1
    const now = Date.now()
    const end = Math.max(now, pts[pts.length - 1].ts)
    const start = end - hours * 3_600_000
    const mapped: Row[] = pts.map((p) => ({
      ts: p.ts,
      steal_pct: p.steal_pct,
      steal_max: p.steal_max,
      steal_band: p.steal_max > p.steal_pct ? [p.steal_pct, p.steal_max] : undefined,
      active_pct: p.active_pct,
      ...(isSingle ? { solo: { steal_pct: true as const } } : {}),
    }))
    const maxPeak = pts.reduce((m, p) => Math.max(m, p.steal_max, p.steal_pct), 0)
    const avgStr = pct(data.stats.avg.toFixed(2))
    const maxStr = pct(data.stats.max.toFixed(2))
    const liveStr = live ? `当前 ${pct(live.steal_pct.toFixed(2))} · ` : ""
    return {
      rows: mapped,
      time: timeAxis(start, end, hours, plot),
      value: stealAxis(maxPeak, narrow),
      solo: isSingle,
      title: `CPU 抢占 (ST) · ${liveStr}均值 ${avgStr} · 峰值 ${maxStr}`,
    }
  }, [data, hours, plot, narrow, live])

  const series = useMemo((): Series[] => [
    {
      kind: "band",
      key: "steal_band",
      fill: "var(--color-hot)",
      fillOpacity: 0.12,
      stroke: "var(--color-hot)",
      strokeOpacity: 0.3,
    },
    {
      kind: "area",
      key: "steal_pct",
      stroke: "var(--color-hot)",
      fillOpacity: 0.12,
      solo,
    },
  ], [solo])

  const clock = clockFor(hours)
  const readout = activeRow ? <ReadoutLine row={activeRow} clock={clock} text={stealReadoutText} /> : null

  return (
    <Panel
      title={title}
      keys={[{ label: "抢占 ST", color: "var(--color-hot)" }]}
      readout={readout}
      className={spanFull ? "lg:col-span-2" : undefined}
    >
      <Plot
        rows={rows}
        time={time}
        value={value}
        series={series}
        sync={narrow ? undefined : SYNC}
        onActive={setActiveRow}
        label="CPU 抢占 (ST) 历史曲线"
      />
    </Panel>
  )
})

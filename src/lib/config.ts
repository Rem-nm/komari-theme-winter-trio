import manifest from "../../komari-theme.json"
import { getPublicInfo } from "@/lib/api"

/** The settings declared in komari-theme.json, as this theme reads them. */
export type Config = {
  notice: string
  show_summary: boolean
  show_regions: boolean
  show_toolbar: boolean
  color_mode: "auto" | "light" | "dark"
  footer: string
  show_price: boolean
  show_cost: boolean
  primary_currency: "CNY" | "USD"
  live_rates: boolean
  show_ping: boolean
  ping_probes: string
  ping_hours: "1" | "6" | "24"
  show_steal: boolean
  bamboo: boolean
  bamboo_density: "sparse" | "medium" | "lush"
  hero_style: "scroll" | "map" | "pine"
  inscription: string
}

type Field = {
  key?: string
  type: string
  default?: unknown
  options?: string | { value: string }[]
  min?: number
  max?: number
}

const fields = (manifest.configuration.data as unknown as Field[]).filter(
  (f): f is Field & { key: string } => f.type !== "title" && typeof f.key === "string",
)

function allowedOptions(field: Field): string[] {
  if (typeof field.options === "string") {
    return field.options.split(",").map((s) => s.trim()).filter(Boolean)
  }
  if (Array.isArray(field.options)) {
    return field.options.map((o) => o.value)
  }
  return []
}

function fits(field: Field, value: unknown): boolean {
  switch (field.type) {
    case "boolean":
    case "switch":
      return typeof value === "boolean"
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        && value >= (field.min ?? -Infinity) && value <= (field.max ?? Infinity)
    case "select":
      return allowedOptions(field).includes(String(value))
    default:
      return typeof value === "string"
  }
}

const pick = (saved: Record<string, unknown>) =>
  Object.fromEntries(
    fields.map((f) => {
      const raw = saved[f.key]
      if (f.type === "select" && typeof raw === "number" && fits(f, String(raw))) {
        return [f.key, String(raw)]
      }
      return [f.key, fits(f, raw) ? raw : f.default]
    }),
  ) as Config

/** What the page shows until Komari's `/api/public` answers, and whenever it does not. */
export const DEFAULTS = pick({})

const CACHE_KEY = "winter-trio:config"

/** Last validated settings saved in this browser, for immediate mount across navigations. */
export function cachedConfig(): Config | null {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(CACHE_KEY) : null
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === "object" ? pick(parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function loadConfig(): Promise<Config> {
  return getPublicInfo()
    .then((pub) => {
      let saved: Record<string, unknown> = {}
      const raw = pub?.theme_settings
      if (typeof raw === "string" && raw.trim()) {
        try {
          const parsed = JSON.parse(raw)
          if (parsed && typeof parsed === "object") saved = parsed as Record<string, unknown>
        } catch {
          // ignore invalid JSON
        }
      } else if (raw && typeof raw === "object") {
        saved = raw
      }
      const cfg = pick(saved)
      try {
        if (typeof localStorage !== "undefined") localStorage.setItem(CACHE_KEY, JSON.stringify(cfg))
      } catch {
        // Storage may be disabled for the site.
      }
      return cfg
    })
    .catch(() => cachedConfig() ?? DEFAULTS)
}

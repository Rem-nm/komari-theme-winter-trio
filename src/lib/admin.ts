type ClickLike = {
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  button: number
  preventDefault: () => void
}

const ME_KEY = "winter-trio:me"
const NODES_KEY = "winter-trio:nodes"

let meSnapshot: unknown = null
let nodesSnapshot: { nodes: unknown[]; admin: boolean } | null = null

function readSession<T>(key: string): T | null {
  try {
    const raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(key) : null
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeSession(key: string, value: unknown) {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage may be disabled for the site.
  }
}

function removeSession(key: string) {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(key)
  } catch {
    // Ignore storage errors.
  }
}

export function recordMeSnapshot(me: unknown) {
  meSnapshot = me
  const m = me as { public_page?: boolean; authed?: boolean } | null
  if (m && (m.public_page || m.authed)) writeSession(ME_KEY, me)
  else removeSession(ME_KEY)
}

export function readMeSnapshot<T>(): T | null {
  return (meSnapshot as T | null) ?? readSession<T>(ME_KEY)
}

export function recordNodesSnapshot(nodes: unknown[], admin?: boolean) {
  if (typeof admin === "boolean") nodesSnapshot = { nodes, admin }
  writeSession(NODES_KEY, nodes)
}

export function readNodesSnapshot<T>(): T[] | null {
  if (nodesSnapshot?.nodes) return nodesSnapshot.nodes as T[]
  const cached = readSession<unknown>(NODES_KEY)
  return Array.isArray(cached) ? (cached as T[]) : null
}

/** Kept for compatibility with `src/main.tsx`. */
export function registerHomeUnmount(_fn: () => void) {
  // Komari serves `/admin` as its own app route; no in-place SPA handoff needed.
}

/** No-op on Komari: `/admin` is navigated to directly. */
export function preloadAdmin() {}

/** Navigates to Komari's `/admin` dashboard cleanly. */
export function openAdmin(e: ClickLike) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
  // Let the native `<a href="/admin">` navigation proceed directly.
}

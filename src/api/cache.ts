// localStorage TTL cache. Safari private mode (and quota errors, and disabled storage)
// throw on access, so every read and write is guarded: the app must render without it.

interface Entry<T> { v: T; exp: number }

export function cacheGet<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    const entry = JSON.parse(raw) as Partial<Entry<T>> | null
    if (!entry || typeof entry !== 'object' || typeof entry.exp !== 'number') return null
    if (!(entry.exp > Date.now())) return null
    return entry.v === undefined ? null : entry.v
  } catch {
    return null
  }
}

export function cacheSet<T>(key: string, value: T, ttlMs: number): void {
  try {
    if (value === undefined || !Number.isFinite(ttlMs)) return
    const entry: Entry<T> = { v: value, exp: Date.now() + ttlMs }
    localStorage.setItem(key, JSON.stringify(entry))
  } catch {
    // Storage unavailable or full: the in-memory layer in the client still works.
  }
}

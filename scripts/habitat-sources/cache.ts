import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { dirname, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const ROOT_DIR = resolve(__dirname, '../..')
export const HABITAT_DATA_DIR = resolve(ROOT_DIR, 'data/habitat-sources')
export const API_CACHE_DIR = resolve(HABITAT_DATA_DIR, 'api-cache')

export const USER_AGENT = 'TreeOfLife-HabitatBuilder/1.0 (https://github.com/falko/tree-of-life)'

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10)
}

export class TokenBucketRateLimiter {
  private tokens: number
  private lastRefillMs: number
  private readonly maxTokens: number
  private readonly refillRatePerMs: number
  private queue: Array<() => void> = []
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(requestsPerSecond: number, burst = Math.max(1, Math.ceil(requestsPerSecond))) {
    this.maxTokens = burst
    this.tokens = burst
    this.refillRatePerMs = requestsPerSecond / 1000
    this.lastRefillMs = Date.now()
  }

  private refill(): void {
    const now = Date.now()
    const elapsed = now - this.lastRefillMs
    if (elapsed > 0) {
      this.tokens = Math.min(this.maxTokens, this.tokens + elapsed * this.refillRatePerMs)
      this.lastRefillMs = now
    }
  }

  private drain(): void {
    this.timer = null
    this.refill()
    while (this.queue.length > 0 && this.tokens >= 1) {
      this.tokens -= 1
      const next = this.queue.shift()
      next?.()
    }
    if (this.queue.length > 0 && !this.timer) {
      const waitMs = Math.max(10, Math.ceil((1 - this.tokens) / this.refillRatePerMs))
      this.timer = setTimeout(() => this.drain(), waitMs)
    }
  }

  acquire(): Promise<void> {
    this.refill()
    if (this.tokens >= 1 && this.queue.length === 0) {
      this.tokens -= 1
      return Promise.resolve()
    }
    return new Promise(resolvePromise => {
      this.queue.push(resolvePromise)
      if (!this.timer) {
        const waitMs = Math.max(10, Math.ceil((1 - this.tokens) / this.refillRatePerMs))
        this.timer = setTimeout(() => this.drain(), waitMs)
      }
    })
  }
}

export const gbifLimiter = new TokenBucketRateLimiter(4, 4)
export const obisLimiter = new TokenBucketRateLimiter(3, 3)
export const wikidataLimiter = new TokenBucketRateLimiter(0.5, 1)
export const githubLimiter = new TokenBucketRateLimiter(6, 6)

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null
  const seconds = Number(header)
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(60_000, Math.ceil(seconds * 1000))
  }
  const dateMs = Date.parse(header)
  if (Number.isFinite(dateMs)) {
    return Math.min(60_000, Math.max(500, dateMs - Date.now()))
  }
  return null
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolvePromise => setTimeout(resolvePromise, ms))
}

export interface FetchRetryOptions {
  limiter?: TokenBucketRateLimiter
  headers?: Record<string, string>
  timeoutMs?: number
  maxRetries?: number
  method?: 'GET' | 'POST'
  body?: string
  allow404?: boolean
}

export async function fetchWithRetry(
  url: string,
  options: FetchRetryOptions = {}
): Promise<Response> {
  const {
    limiter,
    headers = {},
    timeoutMs = 30_000,
    maxRetries = 5,
    method = 'GET',
    body,
    allow404 = false,
  } = options

  let lastError: Error | null = null

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (limiter) await limiter.acquire()

    try {
      const res = await fetch(url, {
        method,
        body,
        headers: {
          'User-Agent': USER_AGENT,
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      })

      if (res.status === 404 && allow404) {
        return res
      }

      if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
        const retryAfter = parseRetryAfterMs(res.headers.get('retry-after'))
        const backoffMs =
          retryAfter ?? Math.min(32_000, 1000 * 2 ** attempt + Math.floor(Math.random() * 400))
        if (attempt < maxRetries) {
          await res.body?.cancel().catch(() => {})
          await sleep(backoffMs)
          continue
        }
        throw new Error(`HTTP ${res.status} for ${url} after ${maxRetries + 1} attempts`)
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`)
      }

      return res
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err))
      if (attempt < maxRetries) {
        const backoffMs = Math.min(32_000, 1000 * 2 ** attempt + Math.floor(Math.random() * 400))
        await sleep(backoffMs)
        continue
      }
    }
  }

  throw lastError ?? new Error(`Failed to fetch ${url}`)
}

function safeCachePath(namespace: string, key: string): string {
  const safeKey = key.replace(/[^a-zA-Z0-9._-]/g, '_')
  const dir = resolve(API_CACHE_DIR, namespace)
  mkdirSync(dir, { recursive: true })
  return resolve(dir, safeKey)
}

export async function cachedFetchJson<T>(
  namespace: string,
  key: string,
  url: string,
  options: FetchRetryOptions & { refreshCache?: boolean } = {}
): Promise<T | null> {
  const path = safeCachePath(namespace, `${key}.json`)
  if (!options.refreshCache && existsSync(path)) {
    const raw = readFileSync(path, 'utf8')
    if (raw === 'null') return null
    return JSON.parse(raw) as T
  }

  const res = await fetchWithRetry(url, {
    ...options,
    headers: { Accept: 'application/json', ...options.headers },
  })
  if (res.status === 404) {
    writeFileSync(path, 'null', 'utf8')
    return null
  }
  const data = (await res.json()) as T
  writeFileSync(path, JSON.stringify(data), 'utf8')
  return data
}

export async function cachedFetchBuffer(
  namespace: string,
  key: string,
  url: string,
  options: FetchRetryOptions & { refreshCache?: boolean } = {}
): Promise<Buffer | null> {
  const path = safeCachePath(namespace, key)
  const missPath = `${path}.404`
  if (!options.refreshCache) {
    if (existsSync(path)) return readFileSync(path)
    if (existsSync(missPath)) return null
  }

  const res = await fetchWithRetry(url, options)
  if (res.status === 404) {
    writeFileSync(missPath, '', 'utf8')
    return null
  }
  const buf = Buffer.from(await res.arrayBuffer())
  const tmpPath = `${path}.tmp`
  writeFileSync(tmpPath, buf)
  renameSync(tmpPath, path)
  return buf
}

export async function ensureBulkFile(
  filename: string,
  url: string,
  label: string,
  refresh = false
): Promise<string> {
  mkdirSync(HABITAT_DATA_DIR, { recursive: true })
  const dest = resolve(HABITAT_DATA_DIR, filename)
  if (!refresh && existsSync(dest)) {
    return dest
  }

  console.log(`[cache] Downloading ${label} -> ${dest} ...`)
  const res = await fetchWithRetry(url, { timeoutMs: 300_000, maxRetries: 4 })
  if (!res.body) {
    throw new Error(`Empty response body downloading ${url}`)
  }

  const tmp = `${dest}.tmp`
  const nodeStream = Readable.fromWeb(
    res.body as unknown as import('node:stream/web').ReadableStream
  )
  await pipeline(nodeStream, createWriteStream(tmp))
  renameSync(tmp, dest)
  console.log(`[cache] Downloaded ${label} successfully.`)
  return dest
}

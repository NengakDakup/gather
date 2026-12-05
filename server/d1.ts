import type { Organizer } from "@shared/types"

/**
 * Minimal D1 surface. Declared here instead of pulling in the whole
 * workers-types package, which clashes with the DOM types used by React.
 */
export interface D1Meta {
  duration: number
  changes: number
  last_row_id: number
  rows_read: number
  rows_written: number
  changed_db: boolean
  size_after: number
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[]
  success: boolean
  meta: D1Meta
  error?: string
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch<T = Record<string, unknown>>(
    statements: D1PreparedStatement[],
  ): Promise<Array<D1Result<T>>>
  exec(query: string): Promise<{ count: number; duration: number }>
}

export interface Fetcher {
  fetch(input: Request): Promise<Response>
}

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  HARDENED?: string
  INVITE_SECRET?: string
}

export type AppEnv = {
  Bindings: Env
  Variables: {
    organizer: Organizer
  }
}

function bound(
  db: D1Database,
  sql: string,
  values: unknown[],
): D1PreparedStatement {
  const statement = db.prepare(sql)
  return values.length > 0 ? statement.bind(...values) : statement
}

export async function all<T>(
  db: D1Database,
  sql: string,
  ...values: unknown[]
): Promise<T[]> {
  const result = await bound(db, sql, values).all<T>()
  return result.results
}

export async function first<T>(
  db: D1Database,
  sql: string,
  ...values: unknown[]
): Promise<T | null> {
  return bound(db, sql, values).first<T>()
}

export async function run(
  db: D1Database,
  sql: string,
  ...values: unknown[]
): Promise<D1Result> {
  return bound(db, sql, values).run()
}

export function isUniqueViolation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return message.includes("UNIQUE constraint failed")
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  )
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
}

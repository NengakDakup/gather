import type { CancellationLookup } from "@shared/types"

import { first, hashToken, run, type D1Database } from "./d1"

/**
 * A cancellation token is 24 random bytes rendered as 48 lowercase hex
 * characters. That is far too large to guess, so the token itself is the
 * capability: whoever holds it may release that one seat.
 */
const TOKEN_BYTES = 24
const TOKEN_PATTERN = /^[0-9a-f]{48}$/

export function createCancelToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
}

/** Cheap shape check so junk never reaches the database. */
export function isValidCancelToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value)
}

/** Only the hash is stored, mirroring sessions and team-brief tokens. */
export function hashCancelToken(token: string): Promise<string> {
  return hashToken(token)
}

interface CancellationRow {
  eventId: number
  eventTitle: string
  eventDate: string
  eventLocation: string
}

/** Read-only preview for the confirmation page. No side effects. */
export async function lookupCancellation(
  db: D1Database,
  token: string,
): Promise<CancellationLookup | null> {
  const row = await first<CancellationRow>(
    db,
    `SELECT e.id       AS eventId,
            e.title    AS eventTitle,
            e.date     AS eventDate,
            e.location AS eventLocation
       FROM registrations r
       JOIN events e ON e.id = r.event_id
      WHERE r.cancel_token_hash = ?`,
    await hashCancelToken(token),
  )
  return row ?? null
}

/**
 * Deletes exactly the one registration that owns this token. A single
 * statement by token hash means a used or forged link cannot touch any other
 * row, and there is no read-then-write race.
 */
export async function cancelRegistration(
  db: D1Database,
  token: string,
): Promise<boolean> {
  const result = await run(
    db,
    "DELETE FROM registrations WHERE cancel_token_hash = ?",
    await hashCancelToken(token),
  )
  return result.meta.changes > 0
}

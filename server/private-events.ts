import type {
  Attendee,
  Event,
  GuestListEntry,
  GuestListSummary,
  PrivateInviteEvent,
} from "@shared/types"

import { createCancelToken, hashCancelToken } from "./cancellations"
import { all, first, run, type D1Database } from "./d1"

const INVITE_CODE_BYTES = 24
const INVITE_CODE_PATTERN = /^[0-9a-f]{48}$/

export function createPrivateInviteCode(): string {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(INVITE_CODE_BYTES)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("")
}

export function isValidPrivateInviteCode(value: unknown): value is string {
  return typeof value === "string" && INVITE_CODE_PATTERN.test(value)
}

interface PrivateEventRow {
  id: number
  title: string
  description: string
  date: string
  location: string
  category: string
  capacity: number
  organizer_name: string
  organizer_email: string
  registered: number
}

function toPrivateInviteEvent(row: PrivateEventRow): PrivateInviteEvent {
  const registered = Number(row.registered)
  const capacity = Number(row.capacity)
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    date: row.date,
    location: row.location,
    category: row.category,
    capacity,
    organizer_name: row.organizer_name,
    organizer_email: row.organizer_email,
    registered,
    seatsRemaining: Math.max(0, capacity - registered),
    isPast: Date.parse(row.date) < Date.now(),
  }
}

export async function findPrivateEventByInviteCode(
  db: D1Database,
  code: string,
): Promise<PrivateInviteEvent | null> {
  const row = await first<PrivateEventRow>(
    db,
    `SELECT e.id, e.title, e.description, e.date, e.location, e.category, e.capacity,
            o.name  AS organizer_name,
            o.email AS organizer_email,
            (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id) AS registered
       FROM events e
       JOIN organizers o ON o.id = e.organizer_id
      WHERE e.invite_code = ? AND e.is_private = 1 AND e.status = 'published'`,
    code,
  )
  return row ? toPrivateInviteEvent(row) : null
}

export type GuestCheckResult =
  | { admitted: false }
  | { admitted: true; alreadyRegistered: boolean }

export async function checkGuestAccess(
  db: D1Database,
  code: string,
  email: string,
): Promise<GuestCheckResult> {
  const normalized = email.trim().toLowerCase()
  const row = await first<{ guest_id: number; registration_id: number | null }>(
    db,
    `SELECT g.id AS guest_id, r.id AS registration_id
       FROM events e
       JOIN event_guests g ON g.event_id = e.id AND LOWER(g.email) = ?
       LEFT JOIN registrations r ON r.event_id = e.id AND LOWER(r.email) = ?
      WHERE e.invite_code = ? AND e.is_private = 1 AND e.status = 'published'`,
    normalized,
    normalized,
    code,
  )
  if (!row) return { admitted: false }
  return { admitted: true, alreadyRegistered: row.registration_id !== null }
}

export type PrivateRegisterResult =
  | {
      ok: true
      registration: Attendee
      seatsRemaining: number
      alreadyRegistered: boolean
      cancelToken: string
    }
  | { ok: false; reason: "not_found" | "not_invited" | "event_past" | "full" }

export async function registerPrivateGuest(
  db: D1Database,
  code: string,
  name: string,
  email: string,
): Promise<PrivateRegisterResult> {
  const normalized = email.trim().toLowerCase()
  const event = await findPrivateEventByInviteCode(db, code)
  if (!event) return { ok: false, reason: "not_found" }
  if (event.isPast) return { ok: false, reason: "event_past" }

  const cancelToken = createCancelToken()
  const cancelTokenHash = await hashCancelToken(cancelToken)
  const now = new Date().toISOString()

  const guestRow = await first<{ id: number }>(
    db,
    "SELECT id FROM event_guests WHERE event_id = ? AND LOWER(email) = ?",
    event.id,
    normalized,
  )
  if (!guestRow) return { ok: false, reason: "not_invited" }

  const insertResult = await run(
    db,
    `INSERT INTO registrations (event_id, name, email, cancel_token_hash)
     SELECT e.id, ?, ?, ?
       FROM events e
      WHERE e.id = ?
        AND e.is_private = 1
        AND e.status = 'published'
        AND e.date >= ?
        AND EXISTS (
              SELECT 1 FROM event_guests g
               WHERE g.event_id = e.id AND LOWER(g.email) = ?
            )
        AND (SELECT COUNT(*) FROM registrations WHERE event_id = e.id) < e.capacity
     ON CONFLICT(event_id, email) DO NOTHING`,
    name,
    normalized,
    cancelTokenHash,
    event.id,
    now,
    normalized,
  )

  const existing = await first<Attendee>(
    db,
    `SELECT id, event_id, name, email, created_at
       FROM registrations
      WHERE event_id = ? AND LOWER(email) = ?`,
    event.id,
    normalized,
  )

  if (!existing) {
    const refreshed = await findPrivateEventByInviteCode(db, code)
    if (!refreshed) return { ok: false, reason: "not_found" }
    if (refreshed.isPast) return { ok: false, reason: "event_past" }
    return { ok: false, reason: "full" }
  }

  const alreadyRegistered = insertResult.meta.changes === 0
  if (alreadyRegistered) {
    await run(
      db,
      "UPDATE registrations SET cancel_token_hash = ? WHERE id = ?",
      cancelTokenHash,
      existing.id,
    )
  }

  const updated = await findPrivateEventByInviteCode(db, code)
  return {
    ok: true,
    registration: existing,
    seatsRemaining: updated ? updated.seatsRemaining : 0,
    alreadyRegistered,
    cancelToken,
  }
}

interface GuestRow {
  id: number
  event_id: number
  email: string
  created_at: string
  admitted_at: string | null
  attendee_name: string | null
}

export async function getGuestListForEvent(
  db: D1Database,
  event: Event,
): Promise<{ event: Event; summary: GuestListSummary; guests: GuestListEntry[] }> {
  const rows = await all<GuestRow>(
    db,
    `SELECT g.id, g.event_id, g.email, g.created_at,
            r.created_at AS admitted_at,
            r.name       AS attendee_name
       FROM event_guests g
       LEFT JOIN registrations r
              ON r.event_id = g.event_id AND LOWER(r.email) = LOWER(g.email)
      WHERE g.event_id = ?
      ORDER BY r.created_at IS NULL ASC, g.created_at DESC, g.id DESC`,
    event.id,
  )

  const guests: GuestListEntry[] = rows.map((row) => ({
    id: row.id,
    event_id: row.event_id,
    email: row.email,
    created_at: row.created_at,
    admitted: row.admitted_at !== null,
    admittedAt: row.admitted_at,
    attendeeName: row.attendee_name,
  }))

  const admitted = guests.filter((g) => g.admitted).length
  return {
    event,
    summary: {
      invited: guests.length,
      admitted,
      remaining: guests.length - admitted,
    },
    guests,
  }
}

export async function addGuestsToEvent(
  db: D1Database,
  eventId: number,
  emails: string[],
): Promise<{ added: number; skipped: number }> {
  const unique = Array.from(
    new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean)),
  )
  if (unique.length === 0) return { added: 0, skipped: 0 }

  const results = await db.batch(
    unique.map((email) =>
      db
        .prepare(
          "INSERT OR IGNORE INTO event_guests (event_id, email) VALUES (?, ?)",
        )
        .bind(eventId, email),
    ),
  )

  const added = results.reduce((sum, res) => sum + (res.meta.changes ?? 0), 0)
  return { added, skipped: unique.length - added }
}

export async function removeGuestFromEvent(
  db: D1Database,
  eventId: number,
  guestId: number,
): Promise<boolean> {
  const result = await run(
    db,
    "DELETE FROM event_guests WHERE id = ? AND event_id = ?",
    guestId,
    eventId,
  )
  return result.meta.changes > 0
}

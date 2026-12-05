import type {
  Attendee,
  Event,
  EventInput,
  EventSort,
  EventStatus,
  Inviter,
  MyRegistration,
  WaitlistStatus,
} from "@shared/types"

import { createCancelToken, hashCancelToken } from "./cancellations"
import {
  all,
  first,
  hashToken,
  run,
  type D1Database,
} from "./d1"
import { createPrivateInviteCode } from "./private-events"

interface EventRow {
  id: number
  organizer_id: number
  title: string
  description: string
  date: string
  location: string
  category: string
  capacity: number
  status: EventStatus
  is_private: number
  invite_code: string | null
  created_at: string
}

type EventRowWithCount = EventRow & {
  registered: number
  organizer_name: string
  organizer_email: string
}

const selectWithCount = `
  SELECT e.*,
         o.name  AS organizer_name,
         o.email AS organizer_email,
         (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id) AS registered
  FROM events e
  JOIN organizers o ON o.id = e.organizer_id
`

/** Sort keys from the events page, mapped to real columns. */
const SORT_COLUMNS: Record<EventSort, string> = {
  date: "e.date",
  title: "e.title COLLATE NOCASE",
  seats: "(e.capacity - registered)",
  created: "e.created_at",
}

export interface ListEventsOptions {
  includePast?: boolean
  sort?: string
  order?: string
  /** Hardened build: only ASC or DESC reach the query. */
  strictOrder?: boolean
}

function orderBy(options: ListEventsOptions): string {
  const column =
    SORT_COLUMNS[(options.sort ?? "date") as EventSort] ?? SORT_COLUMNS.date

  // Placeholders can't be used for ORDER BY, so the clause is assembled here.
  // The column comes from the map above; the direction is the dropdown value.
  const direction = options.strictOrder
    ? options.order?.toLowerCase() === "desc"
      ? "DESC"
      : "ASC"
    : options.order?.trim() || "ASC"

  return `ORDER BY ${column} ${direction}, e.id ASC`
}

function toEvent(row: EventRowWithCount, includeInviteCode = false): Event {
  const { is_private, invite_code, ...rest } = row
  return {
    ...rest,
    isPrivate: Boolean(is_private),
    ...(includeInviteCode ? { inviteCode: invite_code } : {}),
    seatsRemaining: Math.max(0, row.capacity - row.registered),
    isPast: Date.parse(row.date) < Date.now(),
  }
}

export async function listEvents(
  db: D1Database,
  options: ListEventsOptions = {},
): Promise<Event[]> {
  const order = orderBy(options)
  const rows = options.includePast
    ? await all<EventRowWithCount>(
        db,
        `${selectWithCount} WHERE e.status = 'published' AND e.is_private = 0 ${order}`,
      )
    : await all<EventRowWithCount>(
        db,
        `${selectWithCount} WHERE e.status = 'published' AND e.is_private = 0 AND e.date >= ? ${order}`,
        new Date().toISOString(),
      )
  return rows.map((row) => toEvent(row, false))
}

export async function listEventsForOrganizer(
  db: D1Database,
  organizerId: number,
): Promise<Event[]> {
  const rows = await all<EventRowWithCount>(
    db,
    `${selectWithCount} WHERE e.organizer_id = ? ORDER BY e.date ASC`,
    organizerId,
  )
  return rows.map((row) => toEvent(row, true))
}

export async function findEvent(
  db: D1Database,
  id: number,
): Promise<Event | null> {
  const row = await first<EventRowWithCount>(
    db,
    `${selectWithCount} WHERE e.id = ? AND e.status = 'published' AND e.is_private = 0`,
    id,
  )
  return row ? toEvent(row, false) : null
}

export async function findEventForOrganizer(
  db: D1Database,
  id: number,
  organizerId: number,
): Promise<Event | null> {
  const row = await first<EventRowWithCount>(
    db,
    `${selectWithCount} WHERE e.id = ? AND e.organizer_id = ?`,
    id,
    organizerId,
  )
  return row ? toEvent(row, true) : null
}

export async function createEvent(
  db: D1Database,
  input: EventInput,
  organizerId: number,
): Promise<Event> {
  const status: EventStatus = input.status ?? "published"
  const isPrivate = input.isPrivate ? 1 : 0
  const inviteCode = isPrivate ? createPrivateInviteCode() : null
  const result = await run(
    db,
    `INSERT INTO events
       (organizer_id, title, description, date, location, category, capacity, status, is_private, invite_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    organizerId,
    input.title,
    input.description,
    input.date,
    input.location,
    input.category,
    input.capacity,
    status,
    isPrivate,
    inviteCode,
  )
  const event = await findEventForOrganizer(
    db,
    Number(result.meta.last_row_id),
    organizerId,
  )
  if (!event) throw new Error("Event was inserted but could not be read back.")
  return event
}

export type UpdateEventResult =
  | { ok: true; event: Event }
  | {
      ok: false
      reason: "not_found" | "capacity_below_registrations"
      registered?: number
    }

export async function updateEvent(
  db: D1Database,
  id: number,
  organizerId: number,
  input: EventInput,
): Promise<UpdateEventResult> {
  const isPrivate = input.isPrivate === undefined ? null : input.isPrivate ? 1 : 0
  const generatedCode = input.isPrivate ? createPrivateInviteCode() : null
  const result = await run(
    db,
    `UPDATE events
        SET title = ?, description = ?, date = ?, location = ?, category = ?, capacity = ?,
            status = COALESCE(?, status),
            is_private = COALESCE(?, is_private),
            invite_code = CASE
              WHEN COALESCE(?, is_private) = 1 THEN COALESCE(invite_code, ?)
              ELSE invite_code
            END
      WHERE id = ? AND organizer_id = ?
        AND ? >= (SELECT COUNT(*) FROM registrations WHERE event_id = events.id)`,
    input.title,
    input.description,
    input.date,
    input.location,
    input.category,
    input.capacity,
    input.status ?? null,
    isPrivate,
    isPrivate,
    generatedCode,
    id,
    organizerId,
    input.capacity,
  )

  const event = await findEventForOrganizer(db, id, organizerId)
  if (!event) return { ok: false, reason: "not_found" }
  if (!result.meta.changes) {
    return { ok: false, reason: "capacity_below_registrations", registered: event.registered }
  }
  return { ok: true, event }
}

export async function setEventStatus(
  db: D1Database,
  id: number,
  organizerId: number,
  status: EventStatus,
): Promise<Event | null> {
  const result = await run(
    db,
    "UPDATE events SET status = ? WHERE id = ? AND organizer_id = ?",
    status,
    id,
    organizerId,
  )
  if (result.meta.changes === 0) return null
  return findEventForOrganizer(db, id, organizerId)
}

const COPY_SUFFIX = " (Copy)"
const MAX_TITLE_LENGTH = 120

function duplicateTitle(title: string): string {
  const maxBase = MAX_TITLE_LENGTH - COPY_SUFFIX.length
  const base = title.length > maxBase ? title.slice(0, maxBase).trimEnd() : title
  return `${base}${COPY_SUFFIX}`
}

/**
 * Duplicates an organizer's event as a fresh draft with zero registrations.
 */
export async function duplicateEvent(
  db: D1Database,
  id: number,
  organizerId: number,
): Promise<Event | null> {
  const existing = await findEventForOrganizer(db, id, organizerId)
  if (!existing) return null

  return createEvent(
    db,
    {
      title: duplicateTitle(existing.title),
      description: existing.description,
      date: existing.date,
      location: existing.location,
      category: existing.category,
      capacity: existing.capacity,
      status: "draft",
      isPrivate: existing.isPrivate,
    },
    organizerId,
  )
}

export async function deleteEvent(
  db: D1Database,
  id: number,
  organizerId: number,
): Promise<boolean> {
  const result = await run(
    db,
    "DELETE FROM events WHERE id = ? AND organizer_id = ?",
    id,
    organizerId,
  )
  return result.meta.changes > 0
}

const queuePosition = `
  (SELECT COUNT(*) FROM event_waitlist ahead
    WHERE ahead.event_id = w.event_id AND ahead.registration_id IS NULL AND ahead.id <= w.id)
`

/**
 * Resolves the display name of an inviter from a verified registration ID,
 * scoped strictly to the event.
 */
export async function findRegistrationInviter(
  db: D1Database,
  eventId: number,
  registrationId: number,
): Promise<Inviter | null> {
  const row = await first<{ name: string }>(
    db,
    "SELECT name FROM registrations WHERE id = ? AND event_id = ?",
    registrationId,
    eventId,
  )
  return row ? { name: row.name } : null
}

export async function waitlistStatus(db: D1Database, eventId: number, receipt: string) {
  return first<WaitlistStatus>(db, `
    SELECT CASE WHEN w.registration_id IS NULL THEN 'waiting' ELSE 'confirmed' END AS status,
           CASE WHEN w.registration_id IS NULL THEN ${queuePosition} ELSE NULL END AS position
      FROM event_waitlist w JOIN events e ON e.id = w.event_id
     WHERE w.event_id = ? AND w.receipt_hash = ? AND e.status = 'published'`,
    eventId, await hashToken(receipt),
  )
}

type AdmissionRow = Attendee & {
  status: "confirmed" | "waiting"
  seatsRemaining: number
  eventDate: string
}

export async function registerForEvent(
  db: D1Database,
  eventId: number,
  name: string,
  email: string,
  referredByRegistrationId: number | null = null,
) {
  const receipt = crypto.randomUUID()
  const receiptHash = await hashToken(receipt)
  const cancelToken = createCancelToken()
  const cancelTokenHash = await hashCancelToken(cancelToken)
  const now = new Date().toISOString()
  // Admission, duplicate detection and the response snapshot share one D1 transaction.
  const [seat, queue, snapshot] = await db.batch<AdmissionRow>([
    db.prepare(`
      INSERT INTO registrations (event_id, name, email, referred_by_registration_id, cancel_token_hash)
      SELECT id, ?, ?,
             CASE
               WHEN ? IS NOT NULL
                AND EXISTS (
                      SELECT 1
                        FROM registrations ref
                       WHERE ref.id = ?
                         AND ref.event_id = ?
                         AND ref.email != ?
                    )
               THEN ?
               ELSE NULL
             END,
             ?
        FROM events e WHERE id = ? AND status = 'published' AND is_private = 0 AND date >= ?
        AND (SELECT COUNT(*) FROM registrations WHERE event_id = e.id) < capacity
      ON CONFLICT(event_id, email) DO NOTHING`).bind(
        name,
        email,
        referredByRegistrationId,
        referredByRegistrationId,
        eventId,
        email,
        referredByRegistrationId,
        cancelTokenHash,
        eventId,
        now,
      ),
    db.prepare(`
      INSERT INTO event_waitlist (event_id, name, email, receipt_hash)
      SELECT id, ?, ?, ? FROM events WHERE id = ? AND status = 'published' AND is_private = 0 AND date >= ?
        AND NOT EXISTS (SELECT 1 FROM registrations WHERE event_id = ? AND email = ?)
      ON CONFLICT(event_id, email) DO NOTHING`)
      .bind(name, email, receiptHash, eventId, now, eventId, email),
    db.prepare(`
      SELECT r.id, r.event_id, r.name, r.email, r.created_at,
             r.referred_by_registration_id,
             e.date AS eventDate,
             CASE WHEN r.id IS NULL THEN 'waiting' ELSE 'confirmed' END AS status,
             e.capacity - (SELECT COUNT(*) FROM registrations WHERE event_id = e.id) AS seatsRemaining
        FROM events e LEFT JOIN registrations r ON r.event_id = e.id AND r.email = ?
       WHERE e.id = ? AND e.status = 'published' AND e.is_private = 0 AND e.date >= ?`).bind(email, eventId, now),
  ])
  const row = snapshot.results[0]
  if (!row) {
    const event = await findEvent(db, eventId)
    return { ok: false, reason: event ? "event_past" : "not_found" } as const
  }
  const { status, seatsRemaining, eventDate, ...registration } = row
  const alreadyRegistered = !seat.meta.changes && !queue.meta.changes

  // Re-submitting an already-confirmed registration refreshes the cancel token
  // so the attendee gets a working link rather than a stale one.
  if (status === "confirmed" && alreadyRegistered) {
    await run(
      db,
      "UPDATE registrations SET cancel_token_hash = ? WHERE id = ?",
      cancelTokenHash,
      registration.id,
    )
  }

  return {
    ok: true,
    registration: status === "confirmed" ? registration : null,
    eventDate,
    status,
    seatsRemaining,
    alreadyRegistered,
    receipt: queue.meta.changes ? receipt : null,
    cancelToken: status === "confirmed" ? cancelToken : null,
  } as const
}

export async function releaseSeat(
  db: D1Database,
  eventId: number,
  registrationId: number,
  organizerId: number,
) {
  const result = await run(db, `
    DELETE FROM registrations WHERE id = ? AND event_id = ?
      AND EXISTS (SELECT 1 FROM events WHERE id = ? AND organizer_id = ? AND date >= ?)`,
    registrationId, eventId, eventId, organizerId, new Date().toISOString(),
  )
  return result.meta.changes > 0
}

interface AttendeeRowWithReferrals {
  id: number
  event_id: number
  name: string
  email: string
  created_at: string
  referred_by_registration_id: number | null
  referral_count: number
}

const attendeeQuery = `
  SELECT r.id, r.event_id, r.name, r.email, r.created_at,
         r.referred_by_registration_id,
         (SELECT COUNT(*)
            FROM registrations child
           WHERE child.referred_by_registration_id = r.id) AS referral_count
    FROM registrations r
   WHERE r.event_id = ?
   ORDER BY r.created_at, r.id`

const waitlistQuery = `
  SELECT id, event_id, name, email, created_at FROM event_waitlist
   WHERE event_id = ? AND registration_id IS NULL ORDER BY id`

function toAttendee(row: AttendeeRowWithReferrals): Attendee {
  const { referral_count, ...rest } = row
  return {
    ...rest,
    referralCount: referral_count,
  }
}

export async function organizerRoster(db: D1Database, eventId: number) {
  const [seats, queue] = await db.batch([
    db.prepare(attendeeQuery).bind(eventId),
    db.prepare(waitlistQuery).bind(eventId),
  ])
  return {
    attendees: (seats.results as unknown as AttendeeRowWithReferrals[]).map(toAttendee),
    waitlist: queue.results as unknown as Attendee[],
  }
}

export async function listAttendees(db: D1Database, eventId: number): Promise<Attendee[]> {
  const rows = await all<AttendeeRowWithReferrals>(db, attendeeQuery, eventId)
  return rows.map(toAttendee)
}

export async function listRegistrationsByEmail(
  db: D1Database,
  email: string,
): Promise<MyRegistration[]> {
  return all<MyRegistration>(
    db,
    `SELECT r.id, r.event_id, r.created_at,
            e.title AS event_title, e.date AS event_date, e.location AS event_location
       FROM registrations r
       JOIN events e ON e.id = r.event_id
      WHERE r.email = ?
      ORDER BY e.date ASC`,
    email,
  )
}

// Characters that make a spreadsheet treat a cell as a formula (OWASP CSV
// injection), including full-width forms and leading control characters.
// Leading whitespace is skipped first, since some importers trim it.
const CSV_FORMULA_PREFIX = /^[\t\r\n ]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/

/**
 * Encodes one CSV field. Every field is quoted so an injected separator
 * (`,` or `;`) cannot start a new cell, embedded quotes are doubled, and any
 * value that could be read as a formula is prefixed with a single quote.
 */
export function csvCell(value: unknown): string {
  let text = String(value ?? "")
  if (CSV_FORMULA_PREFIX.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function attendeesToCsv(attendees: Attendee[]): string {
  const header = "id,event_id,name,email,registered_at,referrals"
  const lines = attendees.map((attendee) =>
    [
      attendee.id,
      attendee.event_id,
      attendee.name,
      attendee.email,
      attendee.created_at,
      attendee.referralCount ?? 0,
    ]
      .map(csvCell)
      .join(","),
  )
  return [header, ...lines].join("\r\n") + "\r\n"
}

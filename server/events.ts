import type {
  Attendee,
  Event,
  EventInput,
  EventSort,
  EventStatus,
  MyRegistration,
} from "@shared/types"

import {
  all,
  first,
  isUniqueViolation,
  run,
  type D1Database,
} from "./d1"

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

function toEvent(row: EventRowWithCount): Event {
  return {
    ...row,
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
        `${selectWithCount} WHERE e.status = 'published' ${order}`,
      )
    : await all<EventRowWithCount>(
        db,
        `${selectWithCount} WHERE e.status = 'published' AND e.date >= ? ${order}`,
        new Date().toISOString(),
      )
  return rows.map(toEvent)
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
  return rows.map(toEvent)
}

export async function findEvent(
  db: D1Database,
  id: number,
): Promise<Event | null> {
  const row = await first<EventRowWithCount>(
    db,
    `${selectWithCount} WHERE e.id = ? AND e.status = 'published'`,
    id,
  )
  return row ? toEvent(row) : null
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
  return row ? toEvent(row) : null
}

export async function createEvent(
  db: D1Database,
  input: EventInput,
  organizerId: number,
): Promise<Event> {
  const status: EventStatus = input.status ?? "published"
  const result = await run(
    db,
    `INSERT INTO events
       (organizer_id, title, description, date, location, category, capacity, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    organizerId,
    input.title,
    input.description,
    input.date,
    input.location,
    input.category,
    input.capacity,
    status,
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
  const existing = await findEventForOrganizer(db, id, organizerId)
  if (!existing) return { ok: false, reason: "not_found" }

  if (input.capacity < existing.registered) {
    return {
      ok: false,
      reason: "capacity_below_registrations",
      registered: existing.registered,
    }
  }

  const status: EventStatus = input.status ?? existing.status

  await run(
    db,
    `UPDATE events
        SET title = ?, description = ?, date = ?, location = ?, category = ?, capacity = ?, status = ?
      WHERE id = ? AND organizer_id = ?`,
    input.title,
    input.description,
    input.date,
    input.location,
    input.category,
    input.capacity,
    status,
    id,
    organizerId,
  )

  const event = await findEventForOrganizer(db, id, organizerId)
  if (!event) throw new Error("Event was updated but could not be read back.")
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

export type RegisterResult =
  | {
      ok: true
      registration: Attendee
      eventDate: string
      seatsRemaining: number
      alreadyRegistered: boolean
    }
  | { ok: false; reason: "not_found" | "event_past" | "full" }

async function existingRegistration(
  db: D1Database,
  eventId: number,
  email: string,
): Promise<RegisterResult> {
  const registration = await first<Attendee>(
    db,
    "SELECT * FROM registrations WHERE event_id = ? AND email = ?",
    eventId,
    email,
  )
  if (!registration) {
    throw new Error("Expected an existing registration but found none.")
  }
  const event = await findEvent(db, eventId)
  if (!event) throw new Error("Event vanished while reading registration.")

  return {
    ok: true,
    registration,
    eventDate: event.date,
    seatsRemaining: event.seatsRemaining,
    alreadyRegistered: true,
  }
}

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

/**
 * One statement, so a seat can never be oversold: the insert only happens when
 * the event is still in the future and the current count is below capacity.
 * When a referral registration ID is supplied, it is attached only if that
 * registration exists for the same event and belongs to a different email.
 */
export async function registerForEvent(
  db: D1Database,
  eventId: number,
  name: string,
  email: string,
  referredByRegistrationId: number | null = null,
): Promise<RegisterResult> {
  try {
    const result = await run(
      db,
      `INSERT INTO registrations (event_id, name, email, referred_by_registration_id)
       SELECT ?, ?, ?,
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
              END
        WHERE EXISTS (
                SELECT 1 FROM events WHERE id = ? AND status = 'published' AND date >= ?
              )
          AND (
                SELECT COUNT(*) FROM registrations WHERE event_id = ?
              ) < (
                SELECT capacity FROM events WHERE id = ?
              )`,
      eventId,
      name,
      email,
      referredByRegistrationId,
      referredByRegistrationId,
      eventId,
      email,
      referredByRegistrationId,
      eventId,
      new Date().toISOString(),
      eventId,
      eventId,
    )

    if (result.meta.changes > 0) {
      const registration = await first<Attendee>(
        db,
        "SELECT * FROM registrations WHERE event_id = ? AND email = ?",
        eventId,
        email,
      )
      const event = await findEvent(db, eventId)
      if (!registration || !event) {
        throw new Error("Registration was inserted but could not be read back.")
      }
      return {
        ok: true,
        registration,
        eventDate: event.date,
        seatsRemaining: event.seatsRemaining,
        alreadyRegistered: false,
      }
    }
  } catch (error) {
    if (isUniqueViolation(error)) {
      return existingRegistration(db, eventId, email)
    }
    throw error
  }

  const event = await findEvent(db, eventId)
  if (!event) return { ok: false, reason: "not_found" }
  if (event.isPast) return { ok: false, reason: "event_past" }
  return { ok: false, reason: "full" }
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

export async function listAttendees(
  db: D1Database,
  eventId: number,
): Promise<Attendee[]> {
  const rows = await all<AttendeeRowWithReferrals>(
    db,
    `SELECT r.id, r.event_id, r.name, r.email, r.created_at,
            r.referred_by_registration_id,
            (SELECT COUNT(*)
               FROM registrations child
              WHERE child.referred_by_registration_id = r.id) AS referral_count
       FROM registrations r
      WHERE r.event_id = ?
      ORDER BY r.created_at ASC`,
    eventId,
  )
  return rows.map(({ referral_count, ...rest }) => ({
    ...rest,
    referralCount: referral_count,
  }))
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

const CSV_FORMULA_PREFIX = /^[=+\-@\t\r]/

function csvCell(value: unknown, neutralizeFormulas: boolean): string {
  let text = String(value ?? "")
  if (neutralizeFormulas && CSV_FORMULA_PREFIX.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function attendeesToCsv(
  attendees: Attendee[],
  neutralizeFormulas: boolean,
): string {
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
      .map((value) => csvCell(value, neutralizeFormulas))
      .join(","),
  )
  return [header, ...lines].join("\r\n") + "\r\n"
}

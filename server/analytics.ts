import type {
  Event,
  EventAnalytics,
  EventStatus,
  OrganizerEventComparisonItem,
  RegistrationTimelinePoint,
} from "@shared/types"

import type { D1Database } from "./d1"

interface EventRowWithCount {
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
  organizer_name: string
  organizer_email: string
  registered: number
}

interface TimelineRow {
  date: string
  count: number
}

interface ComparisonRow {
  id: number
  title: string
  date: string
  category: string
  capacity: number
  registered: number
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10
}

export function calculateFillRate(registered: number, capacity: number): number {
  if (capacity <= 0) return 0
  return roundOneDecimal((registered / capacity) * 100)
}

function toEvent(row: EventRowWithCount, now: number): Event {
  const registered = Number(row.registered)
  const capacity = Number(row.capacity)
  const { is_private, invite_code, ...rest } = row
  return {
    ...rest,
    isPrivate: Boolean(is_private),
    inviteCode: invite_code,
    capacity,
    registered,
    seatsRemaining: Math.max(0, capacity - registered),
    isPast: Date.parse(row.date) < now,
  }
}

/**
 * Fetches per-event analytics for the signed-in organizer in a single D1 batch
 * round-trip: event summary, daily registrations over time, and comparison
 * against the organizer's other events.
 */
export async function getEventAnalyticsForOrganizer(
  db: D1Database,
  eventId: number,
  organizerId: number,
): Promise<EventAnalytics | null> {
  const [eventResult, timelineResult, comparisonResult] = await db.batch([
    db
      .prepare(
        `SELECT e.*,
                o.name  AS organizer_name,
                o.email AS organizer_email,
                (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id) AS registered
           FROM events e
           JOIN organizers o ON o.id = e.organizer_id
          WHERE e.id = ? AND e.organizer_id = ?`,
      )
      .bind(eventId, organizerId),
    db
      .prepare(
        `SELECT substr(r.created_at, 1, 10) AS date,
                COUNT(*) AS count
           FROM registrations r
           JOIN events e ON e.id = r.event_id
          WHERE r.event_id = ? AND e.organizer_id = ?
          GROUP BY substr(r.created_at, 1, 10)
          ORDER BY date ASC`,
      )
      .bind(eventId, organizerId),
    db
      .prepare(
        `SELECT e.id,
                e.title,
                e.date,
                e.category,
                e.capacity,
                COUNT(r.id) AS registered
           FROM events e
           LEFT JOIN registrations r ON r.event_id = e.id
          WHERE e.organizer_id = ?
          GROUP BY e.id
          ORDER BY e.date DESC, e.id DESC`,
      )
      .bind(organizerId),
  ])

  const eventRow = (eventResult.results as unknown as EventRowWithCount[])[0]
  if (!eventRow) return null

  const now = Date.now()
  const event = toEvent(eventRow, now)
  const fillRate = calculateFillRate(event.registered, event.capacity)

  const timelineRows = timelineResult.results as unknown as TimelineRow[]
  let cumulative = 0
  const registrationsOverTime: RegistrationTimelinePoint[] = timelineRows.map(
    (row) => {
      const count = Number(row.count)
      cumulative += count
      return {
        date: row.date,
        count,
        cumulative,
      }
    },
  )

  const comparisonRows = comparisonResult.results as unknown as ComparisonRow[]
  const comparisonEvents: OrganizerEventComparisonItem[] = comparisonRows
    .map((row) => {
      const registered = Number(row.registered)
      const capacity = Number(row.capacity)
      return {
        id: row.id,
        title: row.title,
        date: row.date,
        category: row.category,
        capacity,
        registered,
        seatsRemaining: Math.max(0, capacity - registered),
        fillRate: calculateFillRate(registered, capacity),
        isPast: Date.parse(row.date) < now,
        isCurrent: row.id === eventId,
      }
    })
    .sort((a, b) => {
      if (b.fillRate !== a.fillRate) return b.fillRate - a.fillRate
      if (b.registered !== a.registered) return b.registered - a.registered
      return Date.parse(b.date) - Date.parse(a.date)
    })

  const otherEvents = comparisonEvents.filter((item) => !item.isCurrent)
  const averageFillRate =
    otherEvents.length > 0
      ? roundOneDecimal(
          otherEvents.reduce((sum, item) => sum + item.fillRate, 0) /
            otherEvents.length,
        )
      : null
  const averageRegistered =
    otherEvents.length > 0
      ? roundOneDecimal(
          otherEvents.reduce((sum, item) => sum + item.registered, 0) /
            otherEvents.length,
        )
      : null
  const fillRateDelta =
    averageFillRate === null ? null : roundOneDecimal(fillRate - averageFillRate)
  const rankByFillRate =
    1 + comparisonEvents.filter((item) => item.fillRate > fillRate).length

  return {
    event,
    summary: {
      registered: event.registered,
      capacity: event.capacity,
      seatsRemaining: event.seatsRemaining,
      fillRate,
    },
    registrationsOverTime,
    comparison: {
      totalEvents: comparisonEvents.length,
      otherEventCount: otherEvents.length,
      averageFillRate,
      averageRegistered,
      fillRateDelta,
      rankByFillRate,
      events: comparisonEvents,
    },
  }
}

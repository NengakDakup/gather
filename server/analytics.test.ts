import { describe, expect, it } from "vitest"

import { calculateFillRate, getEventAnalyticsForOrganizer } from "./analytics"
import app from "./app"
import type {
  D1Database,
  D1Meta,
  D1PreparedStatement,
  D1Result,
} from "./d1"

const EMPTY_META: D1Meta = {
  duration: 0,
  changes: 0,
  last_row_id: 0,
  rows_read: 0,
  rows_written: 0,
  changed_db: false,
  size_after: 0,
}

interface RecordedQuery {
  sql: string
  values: unknown[]
}

function createMockDb(batchResults: unknown[][]): {
  db: D1Database
  queries: RecordedQuery[]
} {
  const queries: RecordedQuery[] = []

  const db: D1Database = {
    prepare(query: string): D1PreparedStatement {
      let values: unknown[] = []
      const stmt: D1PreparedStatement = {
        bind(...args: unknown[]) {
          values = args
          return stmt
        },
        async first<T = Record<string, unknown>>() {
          queries.push({ sql: query, values })
          return null as T | null
        },
        async all<T = Record<string, unknown>>() {
          queries.push({ sql: query, values })
          return { results: [] as T[], success: true, meta: EMPTY_META }
        },
        async run<T = Record<string, unknown>>() {
          queries.push({ sql: query, values })
          return { results: [] as T[], success: true, meta: EMPTY_META }
        },
      }
      // Capture query/values when batched via a symbol-free closure
      ;(stmt as D1PreparedStatement & { _record: () => RecordedQuery })._record =
        () => ({ sql: query, values })
      return stmt
    },
    async batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]) {
      for (const stmt of statements) {
        const rec = (
          stmt as D1PreparedStatement & { _record?: () => RecordedQuery }
        )._record
        if (rec) queries.push(rec())
      }
      return batchResults.map(
        (results) =>
          ({
            results: results as T[],
            success: true,
            meta: EMPTY_META,
          }) satisfies D1Result<T>,
      )
    },
    async exec() {
      return { count: 0, duration: 0 }
    },
  }

  return { db, queries }
}

describe("calculateFillRate", () => {
  it("computes percentages rounded to one decimal place", () => {
    expect(calculateFillRate(0, 40)).toBe(0)
    expect(calculateFillRate(20, 40)).toBe(50)
    expect(calculateFillRate(1, 3)).toBe(33.3)
    expect(calculateFillRate(2, 3)).toBe(66.7)
    expect(calculateFillRate(40, 40)).toBe(100)
  })

  it("returns 0 when capacity is zero or negative", () => {
    expect(calculateFillRate(5, 0)).toBe(0)
    expect(calculateFillRate(5, -10)).toBe(0)
  })
})

describe("getEventAnalyticsForOrganizer", () => {
  const futureDate = "2030-06-15T18:00:00.000Z"

  it("returns null when the event is not found for the organizer", async () => {
    const { db, queries } = createMockDb([[], [], []])

    const result = await getEventAnalyticsForOrganizer(db, 99, 5)

    expect(result).toBeNull()
    expect(queries).toHaveLength(3)
    expect(queries[0].values).toEqual([99, 5])
    expect(queries[1].values).toEqual([99, 5])
    expect(queries[2].values).toEqual([5])
  })

  it("computes summary, cumulative timeline, and organizer event comparison", async () => {
    const { db, queries } = createMockDb([
      [
        {
          id: 2,
          organizer_id: 5,
          title: "Design Systems Meetup",
          description: "Talks on design tokens.",
          date: futureDate,
          location: "The Foundry",
          category: "Design",
          capacity: 40,
          created_at: "2026-12-01T10:00:00.000Z",
          organizer_name: "Demo Organizer",
          organizer_email: "organizer@gather.local",
          registered: 30,
        },
      ],
      [
        { date: "2026-12-01", count: 8 },
        { date: "2026-12-02", count: 12 },
        { date: "2026-12-04", count: 10 },
      ],
      [
        {
          id: 1,
          title: "AI Panel",
          date: futureDate,
          category: "Technology",
          capacity: 80,
          registered: 40,
        },
        {
          id: 2,
          title: "Design Systems Meetup",
          date: futureDate,
          category: "Design",
          capacity: 40,
          registered: 30,
        },
        {
          id: 3,
          title: "Workers Deep Dive",
          date: futureDate,
          category: "Workshop",
          capacity: 100,
          registered: 100,
        },
      ],
    ])

    const analytics = await getEventAnalyticsForOrganizer(db, 2, 5)
    expect(analytics).not.toBeNull()
    if (!analytics) return

    // Scoped to organizerId 5 across all 3 D1 statements
    expect(queries).toHaveLength(3)
    expect(queries.every((q) => q.values.includes(5))).toBe(true)

    // Summary numbers match attendee count
    expect(analytics.summary).toEqual({
      registered: 30,
      capacity: 40,
      seatsRemaining: 10,
      fillRate: 75,
    })

    // Registrations over time sum to registered count
    expect(analytics.registrationsOverTime).toEqual([
      { date: "2026-12-01", count: 8, cumulative: 8 },
      { date: "2026-12-02", count: 12, cumulative: 20 },
      { date: "2026-12-04", count: 10, cumulative: 30 },
    ])
    const totalTimeline = analytics.registrationsOverTime.reduce(
      (sum, pt) => sum + pt.count,
      0,
    )
    expect(totalTimeline).toBe(analytics.summary.registered)

    // Comparison against organizer's other events (50% and 100% -> avg 75%, avg reg 70)
    expect(analytics.comparison.totalEvents).toBe(3)
    expect(analytics.comparison.otherEventCount).toBe(2)
    expect(analytics.comparison.averageFillRate).toBe(75)
    expect(analytics.comparison.averageRegistered).toBe(70)
    expect(analytics.comparison.fillRateDelta).toBe(0)
    expect(analytics.comparison.rankByFillRate).toBe(2)
    expect(analytics.comparison.events.map((e) => e.id)).toEqual([3, 2, 1])
    expect(analytics.comparison.events.find((e) => e.id === 2)?.isCurrent).toBe(
      true,
    )
  })

  it("handles an organizer with a single event and zero registrations", async () => {
    const { db } = createMockDb([
      [
        {
          id: 10,
          organizer_id: 7,
          title: "First Event",
          description: "Brand new event.",
          date: futureDate,
          location: "Room 1",
          category: "Community",
          capacity: 25,
          created_at: "2026-12-05T10:00:00.000Z",
          organizer_name: "Solo Organizer",
          organizer_email: "solo@gather.local",
          registered: 0,
        },
      ],
      [],
      [
        {
          id: 10,
          title: "First Event",
          date: futureDate,
          category: "Community",
          capacity: 25,
          registered: 0,
        },
      ],
    ])

    const analytics = await getEventAnalyticsForOrganizer(db, 10, 7)
    expect(analytics).not.toBeNull()
    if (!analytics) return

    expect(analytics.summary).toEqual({
      registered: 0,
      capacity: 25,
      seatsRemaining: 25,
      fillRate: 0,
    })
    expect(analytics.registrationsOverTime).toEqual([])
    expect(analytics.comparison.totalEvents).toBe(1)
    expect(analytics.comparison.otherEventCount).toBe(0)
    expect(analytics.comparison.averageFillRate).toBeNull()
    expect(analytics.comparison.averageRegistered).toBeNull()
    expect(analytics.comparison.fillRateDelta).toBeNull()
    expect(analytics.comparison.rankByFillRate).toBe(1)
  })
})

describe("GET /api/organizer/events/:id/analytics", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const { db } = createMockDb([[], [], []])
    const response = await app.request(
      "/api/organizer/events/1/analytics",
      { method: "GET" },
      { DB: db, ASSETS: { fetch: async () => new Response("ok") } },
    )
    expect(response.status).toBe(401)
  })
})

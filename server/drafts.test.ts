import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { DatabaseSync, type SQLInputValue } from "node:sqlite"
import { beforeEach, describe, expect, it } from "vitest"

import app from "./app"
import type { D1Database, D1PreparedStatement, D1Result, Env } from "./d1"

function createTestD1(): D1Database {
  const sqlite = new DatabaseSync(":memory:")
  sqlite.exec("PRAGMA foreign_keys = ON;")

  for (const file of [
    "migrations/0001_init.sql",
    "migrations/0003_accounts_and_recovery.sql",
    "migrations/0004_event_status.sql",
  ]) {
    sqlite.exec(readFileSync(resolve(process.cwd(), file), "utf8"))
  }

  function makeStatement(sql: string, params: SQLInputValue[] = []): D1PreparedStatement {
    return {
      bind(...values: unknown[]) {
        return makeStatement(sql, values as SQLInputValue[])
      },
      async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
        const row = sqlite.prepare(sql).get(...params) as Record<string, unknown> | undefined
        if (!row) return null
        return (column ? row[column] : row) as T
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const rows = sqlite.prepare(sql).all(...params) as T[]
        return {
          results: rows,
          success: true,
          meta: {
            duration: 0,
            changes: 0,
            last_row_id: 0,
            rows_read: rows.length,
            rows_written: 0,
            changed_db: false,
            size_after: 0,
          },
        }
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const info = sqlite.prepare(sql).run(...params)
        return {
          results: [],
          success: true,
          meta: {
            duration: 0,
            changes: Number(info.changes),
            last_row_id: Number(info.lastInsertRowid),
            rows_read: 0,
            rows_written: Number(info.changes),
            changed_db: Number(info.changes) > 0,
            size_after: 0,
          },
        }
      },
    }
  }

  return {
    prepare(query: string) {
      return makeStatement(query)
    },
    async batch() {
      throw new Error("batch not implemented in test adapter")
    },
    async exec(query: string) {
      sqlite.exec(query)
      return { count: 1, duration: 0 }
    },
  }
}

async function createSessionCookie(
  db: D1Database,
  organizerId: number,
  rawToken: string,
): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(rawToken),
  )
  const tokenHash = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("")
  await db
    .prepare(
      "INSERT INTO sessions (token_hash, organizer_id, expires_at) VALUES (?, ?, ?)",
    )
    .bind(tokenHash, organizerId, Date.now() + 3600_000)
    .run()
  return `gather_session=${rawToken}`
}

describe("drafts and event duplication (end-to-end)", () => {
  let db: D1Database
  let env: Env
  let organizer1Cookie: string
  let organizer2Cookie: string
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

  async function req(path: string, init?: RequestInit) {
    return app.request(path, init, env)
  }

  beforeEach(async () => {
    db = createTestD1()
    env = {
      DB: db,
      ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
      HARDENED: "true",
    }

    await db
      .prepare(
        "INSERT INTO organizers (name, email, role, password_hash) VALUES (?, ?, 'organizer', ?)",
      )
      .bind("Amina Yusuf", "amina@gather.local", "pbkdf2$1$00$00")
      .run()
    await db
      .prepare(
        "INSERT INTO organizers (name, email, role, password_hash) VALUES (?, ?, 'organizer', ?)",
      )
      .bind("Tunde Bello", "tunde@gather.local", "pbkdf2$1$00$00")
      .run()

    organizer1Cookie = await createSessionCookie(db, 1, "org-1-token")
    organizer2Cookie = await createSessionCookie(db, 2, "org-2-token")
  })

  it("keeps draft events private from public listings, detail pages, and registrations", async () => {
    // Organizer 1 creates a draft event
    const createRes = await req("/api/organizer/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: organizer1Cookie,
      },
      body: JSON.stringify({
        title: "Secret Launch Party",
        description: "Planning details not ready for the public yet.",
        date: futureDate,
        location: "Wuse II Studio",
        category: "Startup",
        capacity: 50,
        status: "draft",
      }),
    })
    expect(createRes.status).toBe(201)
    const { event: draft } = (await createRes.json()) as {
      event: { id: number; status: string }
    }
    expect(draft.status).toBe("draft")

    // Public list (both default and includePast) does not include the draft
    const listRes = await req("/api/events")
    expect(listRes.status).toBe(200)
    const { events: publicEvents } = (await listRes.json()) as {
      events: Array<{ id: number }>
    }
    expect(publicEvents.some((e) => e.id === draft.id)).toBe(false)

    const allListRes = await req("/api/events?includePast=true")
    const { events: allPublicEvents } = (await allListRes.json()) as {
      events: Array<{ id: number }>
    }
    expect(allPublicEvents.some((e) => e.id === draft.id)).toBe(false)

    // Public detail returns 404
    const detailRes = await req(`/api/events/${draft.id}`)
    expect(detailRes.status).toBe(404)

    // Public registration returns 404 and inserts nothing
    const regRes = await req(`/api/events/${draft.id}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Maya", email: "maya@example.com" }),
    })
    expect(regRes.status).toBe(404)

    // DB trigger also prevents direct registration inserts into drafts
    await expect(
      db
        .prepare("INSERT INTO registrations (event_id, name, email) VALUES (?, ?, ?)")
        .bind(draft.id, "Direct Insert", "direct@example.com")
        .run(),
    ).rejects.toThrow(/event_draft/)

    // Owning organizer sees the draft in their dashboard
    const org1List = await req("/api/organizer/events", {
      headers: { Cookie: organizer1Cookie },
    })
    const { events: org1Events } = (await org1List.json()) as {
      events: Array<{ id: number; status: string }>
    }
    expect(org1Events).toContainEqual(
      expect.objectContaining({ id: draft.id, status: "draft" }),
    )

    // Another organizer cannot see, publish, or duplicate the draft
    const org2Publish = await req(`/api/organizer/events/${draft.id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: organizer2Cookie,
      },
      body: JSON.stringify({ status: "published" }),
    })
    expect(org2Publish.status).toBe(404)

    const org2Dup = await req(`/api/organizer/events/${draft.id}/duplicate`, {
      method: "POST",
      headers: { Cookie: organizer2Cookie },
    })
    expect(org2Dup.status).toBe(404)
  })

  it("allows publishing and unpublishing reversibly", async () => {
    const createRes = await req("/api/organizer/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: organizer1Cookie,
      },
      body: JSON.stringify({
        title: "Abuja Rust Workshop",
        description: "Hands-on Rust systems workshop for web devs.",
        date: futureDate,
        location: "Maitama Lab",
        category: "Workshop",
        capacity: 30,
        status: "draft",
      }),
    })
    const { event } = (await createRes.json()) as { event: { id: number } }

    // Publish the draft
    const pubRes = await req(`/api/organizer/events/${event.id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: organizer1Cookie,
      },
      body: JSON.stringify({ status: "published" }),
    })
    expect(pubRes.status).toBe(200)
    const { event: published } = (await pubRes.json()) as {
      event: { id: number; status: string }
    }
    expect(published.status).toBe("published")

    // Now visible publicly and accepts registrations
    expect((await req(`/api/events/${event.id}`)).status).toBe(200)
    const reg1 = await req(`/api/events/${event.id}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alice", email: "alice@example.com" }),
    })
    expect(reg1.status).toBe(201)

    // Unpublish (revert to draft)
    const unpubRes = await req(`/api/organizer/events/${event.id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: organizer1Cookie,
      },
      body: JSON.stringify({ status: "draft" }),
    })
    expect(unpubRes.status).toBe(200)
    const { event: reverted } = (await unpubRes.json()) as {
      event: { status: string; registered: number }
    }
    expect(reverted.status).toBe("draft")
    expect(reverted.registered).toBe(1)

    // Hidden publicly again and blocks new registrations
    expect((await req(`/api/events/${event.id}`)).status).toBe(404)
    const reg2 = await req(`/api/events/${event.id}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Bola", email: "bola@example.com" }),
    })
    expect(reg2.status).toBe(404)

    // Re-publish again
    const repubRes = await req(`/api/organizer/events/${event.id}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: organizer1Cookie,
      },
      body: JSON.stringify({ status: "published" }),
    })
    expect(repubRes.status).toBe(200)
    expect((await req(`/api/events/${event.id}`)).status).toBe(200)
  })

  it("duplicates an event as a draft with no registrations", async () => {
    // Create a published event and register two attendees
    const createRes = await req("/api/organizer/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: organizer1Cookie,
      },
      body: JSON.stringify({
        title: "Design Systems Meetup",
        description: "An evening of short talks about tokens and components.",
        date: futureDate,
        location: "The Foundry",
        category: "Design",
        capacity: 40,
        status: "published",
      }),
    })
    const { event: source } = (await createRes.json()) as {
      event: {
        id: number
        title: string
        description: string
        date: string
        location: string
        category: string
        capacity: number
      }
    }

    await req(`/api/events/${source.id}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alice", email: "alice@example.com" }),
    })
    await req(`/api/events/${source.id}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Bola", email: "bola@example.com" }),
    })

    // Duplicate in one click
    const dupRes = await req(`/api/organizer/events/${source.id}/duplicate`, {
      method: "POST",
      headers: { Cookie: organizer1Cookie },
    })
    expect(dupRes.status).toBe(201)
    const { event: copy } = (await dupRes.json()) as {
      event: {
        id: number
        title: string
        description: string
        date: string
        location: string
        category: string
        capacity: number
        status: string
        registered: number
        seatsRemaining: number
      }
    }

    expect(copy.id).not.toBe(source.id)
    expect(copy.title).toBe("Design Systems Meetup (Copy)")
    expect(copy.description).toBe(source.description)
    expect(copy.date).toBe(source.date)
    expect(copy.location).toBe(source.location)
    expect(copy.category).toBe(source.category)
    expect(copy.capacity).toBe(source.capacity)
    expect(copy.status).toBe("draft")
    expect(copy.registered).toBe(0)
    expect(copy.seatsRemaining).toBe(40)

    // Duplicate is private until published and rejects registrations
    expect((await req(`/api/events/${copy.id}`)).status).toBe(404)
    const dupReg = await req(`/api/events/${copy.id}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Chidi", email: "chidi@example.com" }),
    })
    expect(dupReg.status).toBe(404)

    // Duplicate has 0 attendees in organizer view, source still has 2
    const copyAttendees = await req(`/api/organizer/events/${copy.id}/attendees`, {
      headers: { Cookie: organizer1Cookie },
    })
    expect(((await copyAttendees.json()) as { attendees: unknown[] }).attendees).toHaveLength(0)

    const sourceAttendees = await req(`/api/organizer/events/${source.id}/attendees`, {
      headers: { Cookie: organizer1Cookie },
    })
    expect(((await sourceAttendees.json()) as { attendees: unknown[] }).attendees).toHaveLength(2)
  })
})

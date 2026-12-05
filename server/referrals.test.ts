import { readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { DatabaseSync, type SQLInputValue } from "node:sqlite"
import { beforeEach, describe, expect, it } from "vitest"

import app from "./app"
import type { D1Database, D1PreparedStatement, D1Result, Env } from "./d1"
import { signInviteToken } from "./invites"

const INVITE_SECRET = "test-referral-secret"

function createTestD1(): D1Database {
  const sqlite = new DatabaseSync(":memory:")
  sqlite.exec("PRAGMA foreign_keys = ON;")

  const migrationsDir = resolve(process.cwd(), "migrations")
  for (const file of readdirSync(migrationsDir).sort()) {
    if (!file.endsWith(".sql") || file === "0002_seed.sql") continue
    sqlite.exec(readFileSync(resolve(migrationsDir, file), "utf8"))
  }

  type TestStmt = D1PreparedStatement & { _exec: () => Promise<D1Result<unknown>> }

  function makeStatement(sql: string, params: SQLInputValue[] = []): TestStmt {
    const stmt: TestStmt = {
      bind(...values: unknown[]) {
        return makeStatement(sql, values as SQLInputValue[])
      },
      async _exec() {
        if (/^\s*SELECT\b/i.test(sql)) {
          return stmt.all()
        }
        return stmt.run()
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
    return stmt
  }

  return {
    prepare(query: string) {
      return makeStatement(query)
    },
    async batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      sqlite.exec("BEGIN")
      try {
        const results: D1Result<T>[] = []
        for (const s of statements) {
          results.push((await (s as TestStmt)._exec()) as D1Result<T>)
        }
        sqlite.exec("COMMIT")
        return results
      } catch (err) {
        sqlite.exec("ROLLBACK")
        throw err
      }
    },
    async exec(query: string) {
      sqlite.exec(query)
      return { count: 1, duration: 0 }
    },
  }
}

describe("attendee invitation links (end-to-end)", () => {
  let db: D1Database
  let env: Env
  let organizerCookie: string
  let eventId: number
  let otherEventId: number

  async function req(path: string, init?: RequestInit) {
    return app.request(path, init, env)
  }

  beforeEach(async () => {
    db = createTestD1()
    env = {
      DB: db,
      ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
      HARDENED: "true",
      INVITE_SECRET,
    }

    // Seed an organizer and sign in to get a session cookie
    await db
      .prepare(
        "INSERT INTO organizers (name, email, role, password_hash) VALUES (?, ?, 'organizer', ?)",
      )
      .bind("Amina Yusuf", "amina@gather.local", "pbkdf2$1$00$00")
      .run()

    // Create a valid session directly for organizer #1
    const rawToken = "test-session-token-for-organizer-1"
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(rawToken),
    )
    const tokenHash = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("")
    await db
      .prepare(
        "INSERT INTO sessions (token_hash, organizer_id, expires_at) VALUES (?, 1, ?)",
      )
      .bind(tokenHash, Date.now() + 3600_000)
      .run()
    organizerCookie = `gather_session=${rawToken}`

    // Create two future events: event #1 (capacity 3) and event #2 (capacity 5)
    const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    const res1 = await db
      .prepare(
        `INSERT INTO events (organizer_id, title, description, date, location, category, capacity)
         VALUES (1, 'Abuja AI Night', 'Talks and demos on AI engineering.', ?, 'Wuse II Hub', 'Technology', 3)`,
      )
      .bind(futureDate)
      .run()
    eventId = Number(res1.meta.last_row_id)

    const res2 = await db
      .prepare(
        `INSERT INTO events (organizer_id, title, description, date, location, category, capacity)
         VALUES (1, 'Design Crit', 'Reviewing interfaces together.', ?, 'Maitama Studio', 'Design', 5)`,
      )
      .bind(futureDate)
      .run()
    otherEventId = Number(res2.meta.last_row_id)
  })

  it("issues a signed invite token, names the inviter on open, records referrals, and surfaces counts to the organizer", async () => {
    // 1. Alice registers
    const aliceRes = await req(`/api/events/${eventId}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alice Obi", email: "alice@example.com" }),
    })
    expect(aliceRes.status).toBe(201)
    const aliceBody = (await aliceRes.json()) as {
      registration: { id: number }
      inviteToken: string
      alreadyRegistered: boolean
    }
    expect(aliceBody.inviteToken).toBeTruthy()
    expect(aliceBody.alreadyRegistered).toBe(false)

    // 2. Friend opens the event with Alice's invite token
    const viewRes = await req(
      `/api/events/${eventId}?ref=${encodeURIComponent(aliceBody.inviteToken)}`,
    )
    expect(viewRes.status).toBe(200)
    const viewBody = (await viewRes.json()) as {
      event: { id: number }
      inviter: { name: string } | null
    }
    expect(viewBody.event.id).toBe(eventId)
    expect(viewBody.inviter).toEqual({ name: "Alice Obi" })

    // 3. Two friends register using Alice's invite token
    for (const friend of [
      { name: "Bola Ade", email: "bola@example.com" },
      { name: "Chidi Eze", email: "chidi@example.com" },
    ]) {
      const regRes = await req(`/api/events/${eventId}/registrations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...friend, ref: aliceBody.inviteToken }),
      })
      expect(regRes.status).toBe(201)
    }

    // 4. Organizer sees referral counts per attendee
    const attendeesRes = await req(`/api/organizer/events/${eventId}/attendees`, {
      headers: { Cookie: organizerCookie },
    })
    expect(attendeesRes.status).toBe(200)
    const attendeesBody = (await attendeesRes.json()) as {
      attendees: Array<{ name: string; email: string; referralCount: number }>
    }

    const byEmail = new Map(attendeesBody.attendees.map((a) => [a.email, a]))
    expect(byEmail.get("alice@example.com")?.referralCount).toBe(2)
    expect(byEmail.get("bola@example.com")?.referralCount).toBe(0)
    expect(byEmail.get("chidi@example.com")?.referralCount).toBe(0)

    // 5. CSV export includes referral counts
    const csvRes = await req(`/api/organizer/events/${eventId}/attendees/export`, {
      headers: { Cookie: organizerCookie },
    })
    expect(csvRes.status).toBe(200)
    const csv = await csvRes.text()
    expect(csv).toContain("referrals")
    expect(csv).toContain('"Alice Obi","alice@example.com"')
    expect(csv).toMatch(/"Alice Obi","alice@example\.com","[^",\r\n]+","2"/)
  })

  it("ignores tampered, expired, and cross-event tokens so they grant nothing", async () => {
    const aliceRes = await req(`/api/events/${eventId}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alice Obi", email: "alice@example.com" }),
    })
    const { registration, inviteToken } = (await aliceRes.json()) as {
      registration: { id: number }
      inviteToken: string
    }

    const tampered = `${inviteToken}tampered`
    const expired = await signInviteToken(
      { registrationId: registration.id, eventId, expiresAt: Date.now() - 1000 },
      INVITE_SECRET,
    )

    // Viewing with tampered or expired token shows no inviter
    for (const badToken of [tampered, expired]) {
      const res = await req(
        `/api/events/${eventId}?ref=${encodeURIComponent(badToken)}`,
      )
      expect(res.status).toBe(200)
      const body = (await res.json()) as { inviter: { name: string } | null }
      expect(body.inviter).toBeNull()
    }

    // Viewing another event with event #1's valid token shows no inviter
    const crossRes = await req(
      `/api/events/${otherEventId}?ref=${encodeURIComponent(inviteToken)}`,
    )
    expect(crossRes.status).toBe(200)
    const crossBody = (await crossRes.json()) as { inviter: { name: string } | null }
    expect(crossBody.inviter).toBeNull()

    // Registering with tampered or expired token succeeds normally but records 0 referrals
    await req(`/api/events/${eventId}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Bola Ade",
        email: "bola@example.com",
        ref: tampered,
      }),
    })
    await req(`/api/events/${eventId}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Chidi Eze",
        email: "chidi@example.com",
        ref: expired,
      }),
    })

    const attendeesRes = await req(`/api/organizer/events/${eventId}/attendees`, {
      headers: { Cookie: organizerCookie },
    })
    const { attendees } = (await attendeesRes.json()) as {
      attendees: Array<{ email: string; referralCount: number }>
    }
    expect(attendees.find((a) => a.email === "alice@example.com")?.referralCount).toBe(0)
  })

  it("never bypasses capacity or duplicate rules", async () => {
    // Event #1 has capacity 3
    const aliceRes = await req(`/api/events/${eventId}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alice Obi", email: "alice@example.com" }),
    })
    const { inviteToken } = (await aliceRes.json()) as { inviteToken: string }

    // Duplicate registration (including self-referral) returns 200 and doesn't increment referrals
    const dupRes = await req(`/api/events/${eventId}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Alice Obi",
        email: "alice@example.com",
        ref: inviteToken,
      }),
    })
    expect(dupRes.status).toBe(200)
    const dupBody = (await dupRes.json()) as {
      alreadyRegistered: boolean
      inviteToken: string
    }
    expect(dupBody.alreadyRegistered).toBe(true)
    expect(dupBody.inviteToken).toBeTruthy()

    // Fill remaining 2 seats
    await req(`/api/events/${eventId}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Bola", email: "bola@example.com", ref: inviteToken }),
    })
    await req(`/api/events/${eventId}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Chidi", email: "chidi@example.com", ref: inviteToken }),
    })

    // 4th person with valid invite link is waitlisted rather than bypassing capacity
    const fullRes = await req(`/api/events/${eventId}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Damilola", email: "dami@example.com", ref: inviteToken }),
    })
    expect(fullRes.status).toBe(201)
    const fullBody = (await fullRes.json()) as {
      status: string
      registration: unknown
      inviteToken: string | null
    }
    expect(fullBody.status).toBe("waiting")
    expect(fullBody.registration).toBeNull()
    expect(fullBody.inviteToken).toBeNull()

    // Alice has exactly 2 referrals (Bola + Chidi), not 3 or 4, and confirmed seats stay at capacity (3)
    const attendeesRes = await req(`/api/organizer/events/${eventId}/attendees`, {
      headers: { Cookie: organizerCookie },
    })
    const { attendees, waitlist } = (await attendeesRes.json()) as {
      attendees: Array<{ email: string; referralCount: number }>
      waitlist: Array<{ email: string }>
    }
    expect(attendees).toHaveLength(3)
    expect(waitlist.map((w) => w.email)).toContain("dami@example.com")
    expect(attendees.find((a) => a.email === "alice@example.com")?.referralCount).toBe(2)
  })

  it("never exposes a missing or non-public event via a referral token", async () => {
    const forgedForMissing = await signInviteToken(
      { registrationId: 1, eventId: 99999, expiresAt: Date.now() + 60_000 },
      INVITE_SECRET,
    )
    const res = await req(
      `/api/events/99999?ref=${encodeURIComponent(forgedForMissing)}`,
    )
    expect(res.status).toBe(404)
    const body = (await res.json()) as Record<string, unknown>
    expect(body).not.toHaveProperty("inviter")
    expect(body).not.toHaveProperty("event")
  })
})

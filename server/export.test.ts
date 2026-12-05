import { readFileSync } from "node:fs"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { getPlatformProxy, unstable_splitSqlQuery } from "wrangler"

import type { Attendee } from "@shared/types"

import app from "./app"
import { hashToken, type Env } from "./d1"
import { attendeesToCsv, createEvent, csvCell } from "./events"

describe("csvCell", () => {
  it("quotes every field and doubles embedded quotes", () => {
    expect(csvCell("Ada")).toBe('"Ada"')
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"')
    expect(csvCell(null)).toBe('""')
    expect(csvCell(42)).toBe('"42"')
  })

  it.each([
    "=1+2",
    "+1+2",
    "-1+2",
    "@SUM(A1)",
    "\t=1+2",
    "\r=1+2",
    "\n=1+2",
    "＝1+2",
    "＋1+2",
    "－1+2",
    "＠SUM(A1)",
    "  =HYPERLINK(\"http://evil\")",
  ])("neutralises a cell starting with %j", (value) => {
    const cell = csvCell(value)
    expect(cell.startsWith(`"'`)).toBe(true)
  })

  it("keeps an injected separator inside one quoted field (OWASP example)", () => {
    expect(csvCell('=1+2";=1+2')).toBe(`"'=1+2"";=1+2"`)
  })

  it("leaves ordinary values untouched apart from quoting", () => {
    expect(csvCell("ada@example.com")).toBe('"ada@example.com"')
    expect(csvCell("Mary-Jane")).toBe('"Mary-Jane"')
  })
})

describe("attendeesToCsv", () => {
  it("writes a header and one neutralised row per attendee", () => {
    const attendee: Attendee = {
      id: 1,
      event_id: 7,
      name: "=cmd|' /C calc'!A0",
      email: "a@example.com",
      created_at: "2026-12-01 10:00:00",
    }
    expect(attendeesToCsv([attendee])).toBe(
      'id,event_id,name,email,registered_at\r\n' +
        `"1","7","'=cmd|' /C calc'!A0","a@example.com","2026-12-01 10:00:00"\r\n`,
    )
  })
})

describe("attendee CSV export route on local D1", () => {
  let env: Env
  let dispose: () => Promise<void>
  let ownedEventId: number
  let otherEventId: number

  const cookie = (token: string) => ({ Cookie: `gather_session=${token}` })

  beforeAll(async () => {
    const proxy = await getPlatformProxy<Env>({
      persist: false,
      remoteBindings: false,
    })
    env = proxy.env
    dispose = proxy.dispose
    for (const migration of ["0001_init", "0003_accounts_and_recovery"]) {
      const sql = readFileSync(
        new URL(`../migrations/${migration}.sql`, import.meta.url),
        "utf8",
      )
      await env.DB.batch(
        unstable_splitSqlQuery(sql).map((statement) => env.DB.prepare(statement)),
      )
    }
    const accounts = [
      [101, "csv-owner", "organizer"],
      [102, "csv-other", "organizer"],
      [103, "csv-attendee", "attendee"],
    ] as const
    for (const [id, token, role] of accounts) {
      await env.DB.prepare(
        "INSERT INTO organizers (id, name, email, password_hash, role) VALUES (?, ?, ?, '', ?)",
      )
        .bind(id, token, `${token}@example.com`, role)
        .run()
      await env.DB.prepare(
        "INSERT INTO sessions (organizer_id, token_hash, expires_at) VALUES (?, ?, ?)",
      )
        .bind(id, await hashToken(token), Date.now() + 60_000)
        .run()
    }

    const input = {
      title: "CSV Night",
      description: "Export test event.",
      date: "2099-10-01T12:00:00.000Z",
      location: "Abuja",
      category: "Workshop",
      capacity: 10,
    }
    ownedEventId = (await createEvent(env.DB, input, 101)).id
    otherEventId = (await createEvent(env.DB, { ...input, title: "Secret" }, 102)).id

    const register = env.DB.prepare(
      "INSERT INTO registrations (event_id, name, email) VALUES (?, ?, ?)",
    )
    await env.DB.batch([
      register.bind(ownedEventId, "=HYPERLINK(\"http://evil\")", "owner-guest@example.com"),
      register.bind(otherEventId, "Private Guest", "private-guest@example.com"),
    ])
  })
  afterAll(async () => {
    await dispose?.()
  })

  for (const hardened of ["true", "false"]) {
    describe(`HARDENED=${hardened}`, () => {
      const exportAs = (token: string | null, eventId: number, query = "") =>
        app.request(
          `/api/organizer/events/${eventId}/attendees/export${query}`,
          { headers: token ? cookie(token) : {} },
          { ...env, HARDENED: hardened },
        )

      it("lets the owner export their event, neutralised and uncached", async () => {
        const res = await exportAs("csv-owner", ownedEventId)
        expect(res.status).toBe(200)
        expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8")
        expect(res.headers.get("Content-Disposition")).toBe(
          'attachment; filename="csv-night-attendees.csv"',
        )
        expect(res.headers.get("Cache-Control")).toBe("no-store")
        expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff")
        const body = await res.text()
        expect(body).toContain(`"'=HYPERLINK(""http://evil"")"`)
        expect(body).not.toContain("private-guest@example.com")
      })

      it("refuses another organizer's event", async () => {
        const res = await exportAs("csv-other", ownedEventId)
        expect(res.status).toBe(404)
        expect(await res.text()).not.toContain("owner-guest@example.com")
      })

      it("ignores an eventId query that points at someone else's event", async () => {
        const res = await exportAs(
          "csv-owner",
          ownedEventId,
          `?eventId=${otherEventId}&format=csv`,
        )
        expect(res.status).toBe(200)
        const body = await res.text()
        expect(body).not.toContain("private-guest@example.com")
        expect(body).toContain("owner-guest@example.com")
      })

      it("refuses attendee accounts and anonymous callers", async () => {
        expect((await exportAs("csv-attendee", ownedEventId)).status).toBe(403)
        expect((await exportAs(null, ownedEventId)).status).toBe(401)
      })
    })
  }
})

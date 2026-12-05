import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createTestD1 } from "./test-d1"

import app from "./app"
import { hashToken, type Env } from "./d1"
import { createEvent, duplicateEvent, findEvent, listAttendees, organizerRoster, releaseSeat } from "./events"

describe("event waitlist on local D1", () => {
  let env: Env
  let dispose: () => Promise<void>
  const owner = 1
  const ownerCookie = "gather_session=test-owner"
  const eventInput = {
    title: "Waitlist workshop", description: "A one-seat workshop.",
    date: "2099-10-01T12:00:00.000Z", location: "Abuja", category: "Workshop", capacity: 1,
  }

  beforeAll(async () => {
    const proxy = await createTestD1()
    env = proxy.env
    dispose = proxy.dispose
    for (const [id, token] of [[1, "test-owner"], [2, "test-other"]] as const) {
      await env.DB.prepare("INSERT INTO organizers (id, name, email, password_hash) VALUES (?, ?, ?, '')")
        .bind(id, token, token + "@example.com").run()
      await env.DB.prepare("INSERT INTO sessions (organizer_id, token_hash, expires_at) VALUES (?, ?, ?)")
        .bind(id, await hashToken(token), Date.now() + 60000).run()
    }
  })
  afterAll(async () => { await dispose?.() })

  function join(id: number, name: string) {
    return app.request(`/api/events/${id}/registrations`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email: name + "@example.com" }),
    }, env)
  }

  it("queues concurrent signups exactly once and fills new seats in arrival order", async () => {
    const { id } = await createEvent(env.DB, eventInput, owner)
    const results = await Promise.all(Array.from({ length: 8 }, (_, n) => join(id, "Guest" + n)))
    expect(results.map(r => r.status)).toEqual(Array(8).fill(201))
    expect(await listAttendees(env.DB, id)).toHaveLength(1)
    const queue = (await organizerRoster(env.DB, id)).waitlist
    expect(queue).toHaveLength(7)
    const retry = await join(id, queue[0].name.toUpperCase())
    expect(retry.status).toBe(200)
    expect(retry.headers.get("Set-Cookie")).toBeNull()
    expect(await retry.json()).toMatchObject({ registration: null, alreadyRegistered: true })
    expect((await organizerRoster(env.DB, id)).waitlist).toEqual(queue)
    await env.DB.prepare("UPDATE events SET capacity = 4 WHERE id = ?").bind(id).run()
    expect(((await organizerRoster(env.DB, id)).waitlist).map(p => p.id)).toEqual(queue.slice(3).map(p => p.id))
    expect((await listAttendees(env.DB, id)).map(p => p.email)).toEqual(expect.arrayContaining(queue.slice(0, 3).map(p => p.email)))
    expect((await findEvent(env.DB, id))?.registered).toBe(4)
  })

  it("shows a guest their promotion and lets only the event owner release the seat", async () => {
    const { id } = await createEvent(env.DB, eventInput, owner)
    const booked = await (await join(id, "First")).json() as { registration: { id: number } }
    const waiting = await join(id, "Second")
    const statusCookie = waiting.headers.get("Set-Cookie")!.split(";")[0]
    async function status(cookie: string) {
      const response = await app.request(`/api/events/${id}/waitlist-status`, { headers: { cookie } }, env)
      return response.json()
    }
    expect(await status("")).toEqual({ entry: null })
    expect(await status(statusCookie)).toEqual({ entry: { status: "waiting", position: 1 } })
    const roster = `/api/organizer/events/${id}/attendees`
    const release = (cookie: string) => app.request(roster + "/" + booked.registration.id, {
      method: "DELETE", headers: { cookie },
    }, env)
    expect((await app.request(roster, { headers: { cookie: "gather_session=test-other" } }, env)).status).toBe(404)
    expect(await (await app.request(roster, { headers: { cookie: ownerCookie } }, env)).json())
      .toMatchObject({ waitlist: [{ name: "Second" }] })
    expect((await release("")).status).toBe(401)
    expect((await release("gather_session=test-other")).status).toBe(404)
    const releases = await Promise.all([release(ownerCookie), release(ownerCookie)])
    expect(releases.map(r => r.status).sort()).toEqual([200, 404])
    expect(await status(statusCookie)).toEqual({ entry: { status: "confirmed", position: null } })
    const [promoted] = await listAttendees(env.DB, id)
    expect(promoted.name).toBe("Second")
    await join(id, "Third")
    await releaseSeat(env.DB, id, promoted.id, owner)
    expect(await status(statusCookie)).toEqual({ entry: null })
    expect((await listAttendees(env.DB, id)).map(p => p.name)).toEqual(["Third"])
  })

  it("keeps the original booking and queue if promotion fails mid-release", async () => {
    const { id } = await createEvent(env.DB, eventInput, owner)
    await join(id, "Booked")
    await join(id, "Queued")
    const before = await organizerRoster(env.DB, id)
    // Inject a write failure in this disposable database to verify transaction rollback.
    await env.DB.prepare(`
      CREATE TRIGGER fail_test_promotion BEFORE INSERT ON registrations
      WHEN NEW.email = 'queued@example.com'
      BEGIN SELECT RAISE(ABORT, 'simulated failure'); END`).run()
    try {
      await expect(releaseSeat(env.DB, id, before.attendees[0].id, owner)).rejects.toThrow()
      expect(await organizerRoster(env.DB, id)).toEqual(before)
    } finally {
      await env.DB.prepare("DROP TRIGGER fail_test_promotion").run()
    }
  })

  it("pauses the queue while a draft, leaves copies empty and promotes on republish", async () => {
    const { id } = await createEvent(env.DB, eventInput, owner)
    await join(id, "Booked")
    const waiting = await join(id, "Queued")
    const cookie = waiting.headers.get("Set-Cookie")!.split(";")[0]
    const copy = await duplicateEvent(env.DB, id, owner)
    expect(copy?.status).toBe("draft")
    expect(await organizerRoster(env.DB, copy!.id)).toEqual({ attendees: [], waitlist: [] })

    await env.DB.prepare("UPDATE events SET status = 'draft', capacity = 2 WHERE id = ?").bind(id).run()
    expect((await join(id, "Late")).status).toBe(404)
    const status = await app.request(`/api/events/${id}/waitlist-status`, { headers: { cookie } }, env)
    expect(await status.json()).toEqual({ entry: null })
    const roster = await organizerRoster(env.DB, id)
    expect(roster.waitlist.map(p => p.name)).toEqual(["Queued"])
    await releaseSeat(env.DB, id, roster.attendees[0].id, owner)
    expect(await listAttendees(env.DB, id)).toHaveLength(0)
    await env.DB.prepare("UPDATE events SET status = 'published' WHERE id = ?").bind(id).run()
    expect((await listAttendees(env.DB, id)).map(p => p.name)).toEqual(["Queued"])
  })

  it("closes past events and removes their queue when an event is deleted", async () => {
    const { id } = await createEvent(env.DB, eventInput, owner)
    await join(id, "First")
    await join(id, "Second")
    await env.DB.prepare("UPDATE events SET date = '2000-01-01' WHERE id = ?").bind(id).run()
    expect((await join(id, "Third")).status).toBe(409)
    expect((await organizerRoster(env.DB, id)).waitlist).toHaveLength(1)
    await env.DB.prepare("DELETE FROM events WHERE id = ?").bind(id).run()
    expect((await organizerRoster(env.DB, id)).waitlist).toEqual([])
    expect((await join(id, "Third")).status).toBe(404)
  })

  it("promotes the next waitlisted guest when a confirmed seat is cancelled via self-service link", async () => {
    const { id } = await createEvent(env.DB, eventInput, owner)
    const firstRes = await join(id, "First")
    const firstBody = (await firstRes.json()) as { cancelToken: string | null }
    expect(firstBody.cancelToken).toBeTruthy()

    const secondRes = await join(id, "Second")
    const secondCookie = secondRes.headers.get("Set-Cookie")!.split(";")[0]
    await join(id, "Third")

    // Previewing the cancel link does not release the seat or promote anyone
    const preview = await app.request(`/api/registrations/cancel/${firstBody.cancelToken}`, {}, env)
    expect(preview.status).toBe(200)
    expect((await listAttendees(env.DB, id)).map(p => p.name)).toEqual(["First"])

    // Confirming cancellation frees the seat and promotes Second in FIFO order
    const cancel = await app.request(
      `/api/registrations/cancel/${firstBody.cancelToken}`,
      { method: "POST" },
      env,
    )
    expect(cancel.status).toBe(200)
    expect(await cancel.json()).toEqual({ cancelled: true })

    const roster = await organizerRoster(env.DB, id)
    expect(roster.attendees.map(p => p.name)).toEqual(["Second"])
    expect(roster.waitlist.map(p => p.name)).toEqual(["Third"])

    const status = await app.request(`/api/events/${id}/waitlist-status`, { headers: { cookie: secondCookie } }, env)
    expect(await status.json()).toEqual({ entry: { status: "confirmed", position: null } })

    // Reusing the same cancel token returns 404 and does not disturb the promoted seat
    const reuse = await app.request(
      `/api/registrations/cancel/${firstBody.cancelToken}`,
      { method: "POST" },
      env,
    )
    expect(reuse.status).toBe(404)
    expect((await listAttendees(env.DB, id)).map(p => p.name)).toEqual(["Second"])
  })
})

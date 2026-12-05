import { afterAll, beforeAll, describe, expect, it } from "vitest"

import app from "./app"
import { hashToken, type Env } from "./d1"
import { signInviteToken } from "./invites"
import { createTestD1 } from "./test-d1"

const FUTURE_DATE = "2099-11-15T18:00:00.000Z"

describe("private events and guest-list admission (end-to-end)", () => {
  let env: Env
  let dispose: () => Promise<void>
  const ownerCookie = "gather_session=private-owner"
  const otherCookie = "gather_session=private-other"

  beforeAll(async () => {
    const proxy = await createTestD1()
    env = proxy.env
    dispose = proxy.dispose

    for (const [id, token] of [
      [201, "private-owner"],
      [202, "private-other"],
    ] as const) {
      await env.DB.prepare(
        "INSERT INTO organizers (id, name, email, password_hash, role) VALUES (?, ?, ?, '', 'organizer')",
      )
        .bind(id, token, `${token}@example.com`)
        .run()
      await env.DB.prepare(
        "INSERT INTO sessions (organizer_id, token_hash, expires_at) VALUES (?, ?, ?)",
      )
        .bind(id, await hashToken(token), Date.now() + 60_000)
        .run()
    }
  })

  afterAll(async () => {
    await dispose?.()
  })

  function req(path: string, init?: RequestInit) {
    return app.request(path, init, env)
  }

  async function createPrivateEvent(overrides: Record<string, unknown> = {}) {
    const res = await req("/api/organizer/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: ownerCookie,
      },
      body: JSON.stringify({
        title: "Founders Dinner",
        description: "Invite-only dinner for founding team members.",
        date: FUTURE_DATE,
        location: "Secret Loft",
        category: "Community",
        capacity: 2,
        status: "published",
        isPrivate: true,
        ...overrides,
      }),
    })
    expect(res.status).toBe(201)
    const body = (await res.json()) as {
      event: { id: number; isPrivate: boolean; inviteCode: string | null }
    }
    expect(body.event.isPrivate).toBe(true)
    expect(body.event.inviteCode).toMatch(/^[0-9a-f]{48}$/)
    return body.event
  }

  it("hides private events from public listings, direct lookup, referral links, and public registration", async () => {
    const priv = await createPrivateEvent({ title: "Hidden Summit" })

    const listRes = await req("/api/events?includePast=true")
    const listBody = (await listRes.json()) as { events: Array<{ id: number }> }
    expect(listBody.events.some((e) => e.id === priv.id)).toBe(false)

    const detailRes = await req(`/api/events/${priv.id}`)
    expect(detailRes.status).toBe(404)

    const refToken = await signInviteToken(
      { registrationId: 1, eventId: priv.id, expiresAt: Date.now() + 60_000 },
      "dev-secret",
    )
    const refRes = await req(`/api/events/${priv.id}?ref=${encodeURIComponent(refToken)}`)
    expect(refRes.status).toBe(404)

    const pubRegRes = await req(`/api/events/${priv.id}/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Intruder", email: "intruder@example.com" }),
    })
    expect(pubRegRes.status).toBe(404)
  })

  it("manages guest lists, never exposes them on invite links, and admits only listed emails once", async () => {
    const priv = await createPrivateEvent({ capacity: 2 })
    const code = priv.inviteCode!

    // Other organizer cannot view or mutate the guest list
    expect(
      (await req(`/api/organizer/events/${priv.id}/guests`, { headers: { Cookie: otherCookie } })).status,
    ).toBe(404)

    // Add guests (with duplicate email to verify deduplication)
    const addRes = await req(`/api/organizer/events/${priv.id}/guests`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        emails: ["Alice@example.com", "bob@example.com", "alice@example.com", "charlie@example.com"],
      }),
    })
    expect(addRes.status).toBe(201)
    const addBody = (await addRes.json()) as {
      added: number
      summary: { invited: number; admitted: number; remaining: number }
      guests: Array<{ id: number; email: string; admitted: boolean }>
    }
    expect(addBody.added).toBe(3)
    expect(addBody.summary).toEqual({ invited: 3, admitted: 0, remaining: 3 })

    // Invite link returns event info without leaking guest list or inviteCode
    const inviteRes = await req(`/api/invites/${code}`)
    expect(inviteRes.status).toBe(200)
    const inviteBody = (await inviteRes.json()) as { event: Record<string, unknown> }
    expect(inviteBody.event.title).toBe("Founders Dinner")
    expect(inviteBody.event).not.toHaveProperty("guests")
    expect(inviteBody.event).not.toHaveProperty("inviteCode")
    expect(inviteBody.event).not.toHaveProperty("invite_code")

    // Unlisted email receives a clear, non-enumerating response
    const unlistedCheck = await req(`/api/invites/${code}/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "stranger@example.com" }),
    })
    expect(unlistedCheck.status).toBe(200)
    const unlistedBody = (await unlistedCheck.json()) as { admitted: boolean; message: string }
    expect(unlistedBody.admitted).toBe(false)

    // Invalid invite code returns the exact same non-enumerating message
    const badCodeCheck = await req(`/api/invites/${"0".repeat(48)}/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "alice@example.com" }),
    })
    expect(badCodeCheck.status).toBe(200)
    expect(await badCodeCheck.json()).toEqual(unlistedBody)

    // Unlisted email cannot bypass check and register directly
    const unlistedReg = await req(`/api/invites/${code}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Stranger", email: "stranger@example.com" }),
    })
    expect(unlistedReg.status).toBe(403)

    // Listed email passes check (case-insensitive) and registers once
    const aliceCheck = await req(`/api/invites/${code}/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "ALICE@example.com" }),
    })
    expect(await aliceCheck.json()).toEqual({ admitted: true, alreadyRegistered: false })

    const aliceReg = await req(`/api/invites/${code}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alice", email: "alice@example.com" }),
    })
    expect(aliceReg.status).toBe(201)
    const aliceRegBody = (await aliceReg.json()) as {
      alreadyRegistered: boolean
      seatsRemaining: number
      cancelToken: string
    }
    expect(aliceRegBody.alreadyRegistered).toBe(false)
    expect(aliceRegBody.seatsRemaining).toBe(1)
    expect(aliceRegBody.cancelToken).toMatch(/^[0-9a-f]{48}$/)

    // Re-registering same listed email is idempotent (200) and does not consume another seat
    const aliceDup = await req(`/api/invites/${code}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alice", email: "alice@example.com" }),
    })
    expect(aliceDup.status).toBe(200)
    const aliceDupBody = (await aliceDup.json()) as {
      alreadyRegistered: boolean
      seatsRemaining: number
    }
    expect(aliceDupBody.alreadyRegistered).toBe(true)
    expect(aliceDupBody.seatsRemaining).toBe(1)

    // Second listed guest takes the last seat; third listed guest cannot oversell capacity
    const bobReg = await req(`/api/invites/${code}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Bob", email: "bob@example.com" }),
    })
    expect(bobReg.status).toBe(201)

    const charlieReg = await req(`/api/invites/${code}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Charlie", email: "charlie@example.com" }),
    })
    expect(charlieReg.status).toBe(409)

    // Organizer sees invited=3, admitted=2, remaining=1
    const guestsRes = await req(`/api/organizer/events/${priv.id}/guests`, {
      headers: { Cookie: ownerCookie },
    })
    const guestsBody = (await guestsRes.json()) as {
      summary: { invited: number; admitted: number; remaining: number }
      guests: Array<{ id: number; email: string; admitted: boolean }>
    }
    expect(guestsBody.summary).toEqual({ invited: 3, admitted: 2, remaining: 1 })

    // Organizer can remove Charlie from the guest list
    const charlieGuest = guestsBody.guests.find((g) => g.email === "charlie@example.com")!
    const removeRes = await req(`/api/organizer/events/${priv.id}/guests/${charlieGuest.id}`, {
      method: "DELETE",
      headers: { Cookie: ownerCookie },
    })
    expect(removeRes.status).toBe(200)

    const afterRemove = await req(`/api/organizer/events/${priv.id}/guests`, {
      headers: { Cookie: ownerCookie },
    })
    const afterRemoveBody = (await afterRemove.json()) as {
      summary: { invited: number; admitted: number; remaining: number }
    }
    expect(afterRemoveBody.summary).toEqual({ invited: 2, admitted: 2, remaining: 0 })
  })
})

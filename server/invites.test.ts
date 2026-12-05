import { describe, expect, it } from "vitest"

import { signInviteToken, verifyInviteToken } from "./invites"

const SECRET = "test-invite-signing-secret-0123456789"
const NOW = Date.UTC(2030, 0, 15, 12, 0, 0)
const FUTURE = NOW + 7 * 24 * 60 * 60 * 1000

describe("invite tokens", () => {
  it("signs and verifies a valid referral token for the matching event", async () => {
    const token = await signInviteToken(
      { registrationId: 42, eventId: 7, expiresAt: FUTURE },
      SECRET,
      NOW,
    )

    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)

    const verified = await verifyInviteToken(token, 7, SECRET, NOW)
    expect(verified).toEqual({
      ok: true,
      registrationId: 42,
      eventId: 7,
      expiresAt: FUTURE,
    })
  })

  it("rejects a token with a tampered payload", async () => {
    const token = await signInviteToken(
      { registrationId: 42, eventId: 7, expiresAt: FUTURE },
      SECRET,
      NOW,
    )
    const [, signature] = token.split(".")
    const forgedPayload = Buffer.from(
      JSON.stringify({ rid: 99, eid: 7, exp: FUTURE }),
    ).toString("base64url")

    const verified = await verifyInviteToken(
      `${forgedPayload}.${signature}`,
      7,
      SECRET,
      NOW,
    )
    expect(verified).toEqual({ ok: false, reason: "invalid_signature" })
  })

  it("rejects a token with a tampered signature", async () => {
    const token = await signInviteToken(
      { registrationId: 42, eventId: 7, expiresAt: FUTURE },
      SECRET,
      NOW,
    )
    const [payload, signature] = token.split(".")
    const flipped =
      (signature[0] === "A" ? "B" : "A") + signature.slice(1)

    const verified = await verifyInviteToken(
      `${payload}.${flipped}`,
      7,
      SECRET,
      NOW,
    )
    expect(verified).toEqual({ ok: false, reason: "invalid_signature" })
  })

  it("rejects a token signed with a different secret", async () => {
    const token = await signInviteToken(
      { registrationId: 42, eventId: 7, expiresAt: FUTURE },
      "other-secret",
      NOW,
    )

    const verified = await verifyInviteToken(token, 7, SECRET, NOW)
    expect(verified).toEqual({ ok: false, reason: "invalid_signature" })
  })

  it("rejects an expired token", async () => {
    const token = await signInviteToken(
      { registrationId: 42, eventId: 7, expiresAt: NOW - 1 },
      SECRET,
      NOW,
    )

    const verified = await verifyInviteToken(token, 7, SECRET, NOW)
    expect(verified).toEqual({ ok: false, reason: "expired" })
  })

  it("rejects a valid token used for a different event", async () => {
    const token = await signInviteToken(
      { registrationId: 42, eventId: 7, expiresAt: FUTURE },
      SECRET,
      NOW,
    )

    const verified = await verifyInviteToken(token, 8, SECRET, NOW)
    expect(verified).toEqual({ ok: false, reason: "event_mismatch" })
  })

  it("rejects malformed tokens", async () => {
    for (const bad of ["", "not-a-token", "a.b.c", ".sig", "payload.", "!!!.!!!"]) {
      const verified = await verifyInviteToken(bad, 7, SECRET, NOW)
      expect(verified.ok).toBe(false)
    }
  })
})

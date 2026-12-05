const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const DEFAULT_INVITE_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const DEV_INVITE_SECRET = "gather-local-dev-invite-signing-secret"

export interface SignInviteInput {
  registrationId: number
  eventId: number
  expiresAt?: number
}

export type VerifyInviteResult =
  | {
      ok: true
      registrationId: number
      eventId: number
      expiresAt: number
    }
  | {
      ok: false
      reason: "malformed" | "invalid_signature" | "expired" | "event_mismatch"
    }

interface WirePayload {
  rid: number
  eid: number
  exp: number
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ""
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index])
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!text || !/^[A-Za-z0-9_-]+$/.test(text)) return null
  const padded = text.replace(/-/g, "+").replace(/_/g, "/")
  const padLength = (4 - (padded.length % 4)) % 4
  try {
    const binary = atob(padded + "=".repeat(padLength))
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index)
    }
    return bytes
  } catch {
    return null
  }
}

async function importHmacKey(
  secret: string,
  usage: "sign" | "verify",
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  )
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
}

/**
 * Signs a compact, URL-safe referral token bound to a specific registration
 * and event using Web Crypto HMAC-SHA256.
 */
export async function signInviteToken(
  input: SignInviteInput,
  secret: string,
  now = Date.now(),
): Promise<string> {
  const payload: WirePayload = {
    rid: input.registrationId,
    eid: input.eventId,
    exp: input.expiresAt ?? now + DEFAULT_INVITE_TTL_MS,
  }
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)))
  const key = await importHmacKey(secret, "sign")
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(encodedPayload),
  )
  return `${encodedPayload}.${toBase64Url(new Uint8Array(signature))}`
}

/**
 * Verifies a signed referral token's HMAC signature, expiry, and event binding.
 * Any tampered, malformed, expired, or cross-event token fails closed.
 */
export async function verifyInviteToken(
  token: string,
  expectedEventId: number,
  secret: string,
  now = Date.now(),
): Promise<VerifyInviteResult> {
  const parts = token.split(".")
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, reason: "malformed" }
  }

  const [encodedPayload, encodedSignature] = parts
  const payloadBytes = fromBase64Url(encodedPayload)
  const signatureBytes = fromBase64Url(encodedSignature)
  if (!payloadBytes || !signatureBytes) {
    return { ok: false, reason: "malformed" }
  }

  const key = await importHmacKey(secret, "verify")
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    signatureBytes as unknown as BufferSource,
    encoder.encode(encodedPayload),
  )
  if (!valid) {
    return { ok: false, reason: "invalid_signature" }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(decoder.decode(payloadBytes))
  } catch {
    return { ok: false, reason: "malformed" }
  }

  if (!parsed || typeof parsed !== "object") {
    return { ok: false, reason: "malformed" }
  }

  const { rid, eid, exp } = parsed as Partial<WirePayload>
  if (!isPositiveInt(rid) || !isPositiveInt(eid) || !isPositiveInt(exp)) {
    return { ok: false, reason: "malformed" }
  }

  if (exp <= now) {
    return { ok: false, reason: "expired" }
  }

  if (eid !== expectedEventId) {
    return { ok: false, reason: "event_mismatch" }
  }

  return {
    ok: true,
    registrationId: rid,
    eventId: eid,
    expiresAt: exp,
  }
}

export function inviteExpiryForEvent(eventDate: string, now = Date.now()): number {
  const parsed = Date.parse(eventDate)
  if (!Number.isFinite(parsed)) return now + DEFAULT_INVITE_TTL_MS
  // Invite stays valid until the event starts (at least 1 hour if starting soon,
  // capped at 90 days for far-future events).
  const maxExpiry = now + 90 * 24 * 60 * 60 * 1000
  const minExpiry = now + 60 * 60 * 1000
  return Math.min(maxExpiry, Math.max(minExpiry, parsed))
}

import { Hono, type Context } from "hono"
import { bodyLimit } from "hono/body-limit"
import { getCookie, setCookie } from "hono/cookie"
import { logger } from "hono/logger"

import { getEventAnalyticsForOrganizer } from "./analytics"
import {
  currentOrganizer,
  endAllSessionsFor,
  endSession,
  requireAccount,
  requireOrganizer,
  startSession,
} from "./auth"
import type { AppEnv } from "./d1"
import {
  cancelRegistration,
  isValidCancelToken,
  lookupCancellation,
} from "./cancellations"
import {
  attendeesToCsv,
  createEvent,
  deleteEvent,
  duplicateEvent,
  findEvent,
  findEventForOrganizer,
  findRegistrationInviter,
  listAttendees,
  listEvents,
  listEventsForOrganizer,
  listRegistrationsByEmail,
  registerForEvent,
  releaseSeat,
  organizerRoster,
  waitlistStatus,
  setEventStatus,
  updateEvent,
  type UpdateEventResult,
} from "./events"
import {
  DEV_INVITE_SECRET,
  inviteExpiryForEvent,
  signInviteToken,
  verifyInviteToken,
} from "./invites"
import { createMailbox, LAB_MAIL_DOMAIN, readMailbox, sendMail } from "./mail"
import {
  createOrganizer,
  findOrganizerByEmail,
  setPassword,
  updateProfile,
  verifyOrganizerCredentials,
} from "./organizers"
import {
  createParticipant,
  findParticipantByToken,
  listParticipants,
  teamCounts,
  updateParticipant,
} from "./participants"
import { clearOldRateLimits, consumeRateLimit } from "./rate-limit"
import {
  addGuestsToEvent,
  checkGuestAccess,
  findPrivateEventByInviteCode,
  getGuestListForEvent,
  isValidPrivateInviteCode,
  registerPrivateGuest,
  removeGuestFromEvent,
} from "./private-events"
import {
  consumeResetCode,
  createResetCode,
  HARDENED_RESET_POLICY,
  LAB_RESET_POLICY,
} from "./recovery"
import {
  accountSignupSchema,
  eventSchema,
  eventStatusSchema,
  forgotPasswordSchema,
  guestCheckSchema,
  guestListAddSchema,
  loginSchema,
  parseBody,
  participantSchema,
  profileSchema,
  registrationSchema,
  resetPasswordSchema,
  signupSchema,
} from "./validation"

const app = new Hono<AppEnv>()

const PARTICIPANT_COOKIE = "gather_team"
const PARTICIPANT_TTL_MS = 365 * 24 * 60 * 60 * 1000

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
} as const

const apiBodyLimit = bodyLimit({
  maxSize: 48 * 1024,
  onError: (c) => c.json({ message: "Request body is too large." }, 413),
})

function isHardened(c: Context<AppEnv>): boolean {
  return c.env.HARDENED !== "false"
}

function inviteSecret(c: Context<AppEnv>): string {
  return c.env.INVITE_SECRET?.trim() || DEV_INVITE_SECRET
}

app.use("*", logger())
app.use("/api/*", async (c, next) => {
  if (!isHardened(c)) return next()
  return apiBodyLimit(c, next)
})
app.use("*", async (c, next) => {
  await next()
  if (!isHardened(c)) return

  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    c.header(name, value)
  }
  if (new URL(c.req.url).protocol === "https:") {
    c.header(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    )
  }
})

function parseId(value: string): number | null {
  if (!/^\d+$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

async function readJson(c: Context<AppEnv>): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    return null
  }
}

function clientIp(c: Context<AppEnv>): string {
  return (
    c.req.header("cf-connecting-ip")?.trim() ||
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  )
}

function cookieIsSecure(c: Context<AppEnv>): boolean {
  return isHardened(c) && new URL(c.req.url).protocol === "https:"
}

async function guard(
  c: Context<AppEnv>,
  bucket: string,
  limit: number,
  windowMs: number,
): Promise<Response | null> {
  if (!isHardened(c)) return null

  const result = await consumeRateLimit(
    c.env.DB,
    `${bucket}:${clientIp(c)}`,
    limit,
    windowMs,
  )
  if (result.allowed) return null

  c.header("Retry-After", String(result.retryAfterSeconds))
  return c.json(
    { message: "Too many attempts. Please wait a few minutes and try again." },
    429,
  )
}

app.get("/api/health", async (c) => {
  await c.env.DB.prepare("SELECT 1").first()
  return c.json({ ok: true, database: "d1" })
})

app.get("/api/config", (c) => c.json({ hardened: isHardened(c) }))

app.get("/api/events", async (c) => {
  const includePast = c.req.query("includePast") === "true"
  const events = await listEvents(c.env.DB, {
    includePast,
    sort: c.req.query("sort"),
    order: c.req.query("order"),
    strictOrder: isHardened(c),
  })
  return c.json({ events })
})

app.get("/api/events/:id", async (c) => {
  const id = parseId(c.req.param("id"))
  const event = id === null ? null : await findEvent(c.env.DB, id)
  if (!event) return c.json({ message: "Event not found." }, 404)

  const ref = c.req.query("ref")?.trim()
  let inviter = null
  if (ref) {
    const verified = await verifyInviteToken(ref, event.id, inviteSecret(c))
    if (verified.ok) {
      inviter = await findRegistrationInviter(
        c.env.DB,
        event.id,
        verified.registrationId,
      )
    }
  }

  return c.json({ event, inviter })
})

const registrationErrors = {
  not_found: { status: 404, message: "Event not found." },
  event_past: { status: 409, message: "Registration is closed for this event." },
} as const

app.post("/api/events/:id/registrations", async (c) => {
  const id = parseId(c.req.param("id"))
  if (id === null) return c.json({ message: "Event not found." }, 404)

  const parsed = parseBody(registrationSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  let referredByRegistrationId: number | null = null
  if (parsed.data.ref) {
    const verified = await verifyInviteToken(
      parsed.data.ref,
      id,
      inviteSecret(c),
    )
    if (verified.ok) {
      referredByRegistrationId = verified.registrationId
    }
  }

  const result = await registerForEvent(
    c.env.DB,
    id,
    parsed.data.name,
    parsed.data.email,
    referredByRegistrationId,
  )
  if (!result.ok) {
    const failure = registrationErrors[result.reason]
    return c.json({ message: failure.message }, failure.status)
  }

  if (result.receipt) {
    setCookie(c, "gather_waitlist", result.receipt, {
      path: `/api/events/${id}/waitlist-status`,
      httpOnly: true,
      secure: new URL(c.req.url).protocol === "https:",
      sameSite: "Lax",
      maxAge: 365 * 24 * 60 * 60,
    })
  }
  c.header("Cache-Control", "private, no-store")

  const inviteToken = result.registration
    ? await signInviteToken(
        {
          registrationId: result.registration.id,
          eventId: id,
          expiresAt: inviteExpiryForEvent(result.eventDate),
        },
        inviteSecret(c),
      )
    : null
  return c.json(
    {
      status: result.status,
      registration: result.registration,
      seatsRemaining: result.seatsRemaining,
      alreadyRegistered: result.alreadyRegistered,
      inviteToken,
      cancelToken: result.cancelToken,
    },
    result.alreadyRegistered ? 200 : 201,
  )
})

app.get("/api/events/:id/waitlist-status", async (c) => {
  const id = parseId(c.req.param("id"))
  const receipt = getCookie(c, "gather_waitlist")
  c.header("Cache-Control", "private, no-store")
  const entry = id && receipt ? await waitlistStatus(c.env.DB, id, receipt) : null
  return c.json({ entry })
})

const CANCEL_INVALID_MESSAGE =
  "This cancellation link is invalid or has already been used."

const PRIVATE_INVITE_NOT_FOUND =
  "This invite link is not valid or the event is unavailable."
const PRIVATE_GUEST_DENIED =
  "We couldn't verify that email for this invite. Check with the organizer if you think this is a mistake."

app.get("/api/invites/:code", async (c) => {
  const code = c.req.param("code")
  c.header("Cache-Control", "private, no-store")
  if (!isValidPrivateInviteCode(code)) {
    return c.json({ message: PRIVATE_INVITE_NOT_FOUND }, 404)
  }

  const event = await findPrivateEventByInviteCode(c.env.DB, code)
  if (!event) {
    return c.json({ message: PRIVATE_INVITE_NOT_FOUND }, 404)
  }
  return c.json({ event })
})

app.post("/api/invites/:code/check", async (c) => {
  const code = c.req.param("code")
  c.header("Cache-Control", "private, no-store")
  if (!isValidPrivateInviteCode(code)) {
    return c.json({ admitted: false, message: PRIVATE_GUEST_DENIED }, 200)
  }

  const parsed = parseBody(guestCheckSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const check = await checkGuestAccess(c.env.DB, code, parsed.data.email)
  if (!check.admitted) {
    return c.json({ admitted: false, message: PRIVATE_GUEST_DENIED }, 200)
  }

  return c.json({
    admitted: true,
    alreadyRegistered: check.alreadyRegistered,
  })
})

app.post("/api/invites/:code/register", async (c) => {
  const code = c.req.param("code")
  c.header("Cache-Control", "private, no-store")
  if (!isValidPrivateInviteCode(code)) {
    return c.json({ message: PRIVATE_INVITE_NOT_FOUND }, 404)
  }

  const parsed = parseBody(registrationSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const result = await registerPrivateGuest(
    c.env.DB,
    code,
    parsed.data.name,
    parsed.data.email,
  )
  if (!result.ok) {
    if (result.reason === "not_found") {
      return c.json({ message: PRIVATE_INVITE_NOT_FOUND }, 404)
    }
    if (result.reason === "not_invited") {
      return c.json({ message: PRIVATE_GUEST_DENIED }, 403)
    }
    if (result.reason === "event_past") {
      return c.json({ message: "Registration is closed for this event." }, 409)
    }
    return c.json({ message: "This event is at full capacity." }, 409)
  }

  return c.json(
    {
      registration: result.registration,
      seatsRemaining: result.seatsRemaining,
      alreadyRegistered: result.alreadyRegistered,
      cancelToken: result.cancelToken,
    },
    result.alreadyRegistered ? 200 : 201,
  )
})

const cancelTokenPath = "/api/registrations/cancel/:token"

// Preview only: reading the page must never release a seat, or a link preview
// or browser prefetch could cancel someone's registration by accident.
app.get(cancelTokenPath, async (c) => {
  const token = c.req.param("token")
  if (!isValidCancelToken(token)) {
    return c.json({ message: CANCEL_INVALID_MESSAGE }, 404)
  }

  const cancellation = await lookupCancellation(c.env.DB, token)
  if (!cancellation) {
    return c.json({ message: CANCEL_INVALID_MESSAGE }, 404)
  }
  return c.json({ cancellation })
})

// Releasing the seat is a POST so it only happens on an explicit action. The
// delete is keyed on the token hash, so it removes exactly one registration.
app.post(cancelTokenPath, async (c) => {
  const token = c.req.param("token")
  if (!isValidCancelToken(token)) {
    return c.json({ message: CANCEL_INVALID_MESSAGE }, 404)
  }

  const cancelled = await cancelRegistration(c.env.DB, token)
  if (!cancelled) {
    return c.json({ message: CANCEL_INVALID_MESSAGE }, 404)
  }
  return c.json({ cancelled: true })
})

app.get("/api/auth/session", async (c) => {
  const organizer = await currentOrganizer(c)
  return c.json({ authenticated: Boolean(organizer), organizer })
})

app.post("/api/auth/signup", async (c) => {
  const blocked = await guard(c, "signup", 5, 30 * 60 * 1000)
  if (blocked) return blocked

  const body = await readJson(c)

  // New accounts are attendees. Organizers are promoted by the Gather team.
  let input: Parameters<typeof createOrganizer>[1]
  if (isHardened(c)) {
    const parsed = parseBody(signupSchema, body)
    if (!parsed.ok) {
      return c.json({ message: parsed.message, fields: parsed.fields }, 400)
    }
    input = { ...parsed.data, role: "attendee" }
  } else {
    const parsed = parseBody(accountSignupSchema, body)
    if (!parsed.ok) {
      return c.json({ message: parsed.message, fields: parsed.fields }, 400)
    }
    input = parsed.data
  }

  const result = await createOrganizer(c.env.DB, input)
  if (!result.ok) {
    return c.json({ message: "An account with this email already exists." }, 409)
  }

  await startSession(c, result.organizer.id)
  return c.json({ authenticated: true, organizer: result.organizer }, 201)
})

app.post("/api/auth/login", async (c) => {
  const blocked = await guard(c, "login", 10, 10 * 60 * 1000)
  if (blocked) return blocked

  const parsed = parseBody(loginSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const organizer = await verifyOrganizerCredentials(
    c.env.DB,
    parsed.data.email,
    parsed.data.password,
    isHardened(c),
  )
  if (!organizer) {
    return c.json({ message: "Email or password is not correct." }, 401)
  }

  await clearOldRateLimits(c.env.DB)
  await startSession(c, organizer.id)
  return c.json({ authenticated: true, organizer })
})

app.post("/api/auth/logout", async (c) => {
  await endSession(c)
  return c.json({ authenticated: false })
})

const RESET_SENT_MESSAGE =
  "If an account uses that email, we've sent it a reset code. It expires in 15 minutes."
const RESET_INVALID_MESSAGE = "That code is not valid or has expired."

app.post("/api/auth/forgot-password", async (c) => {
  const blocked = await guard(c, "forgot", 5, 15 * 60 * 1000)
  if (blocked) return blocked

  const parsed = parseBody(forgotPasswordSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const policy = isHardened(c) ? HARDENED_RESET_POLICY : LAB_RESET_POLICY
  const account = await findOrganizerByEmail(c.env.DB, parsed.data.email)
  if (account) {
    const code = await createResetCode(c.env.DB, account.id, policy)
    await sendMail(
      c.env.DB,
      account.email,
      "Your Gather password reset code",
      `Hi ${account.name},\n\nYour password reset code is ${code}. It expires in 15 minutes.\n\nIf you didn't ask for this, you can ignore this email.\n\n— Gather`,
    )
  }

  // digits tells the form how many boxes to draw.
  return c.json({ sent: true, message: RESET_SENT_MESSAGE, digits: policy.digits })
})

app.post("/api/auth/reset-password", async (c) => {
  const blocked = await guard(c, "reset", 10, 15 * 60 * 1000)
  if (blocked) return blocked

  const parsed = parseBody(resetPasswordSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const account = await findOrganizerByEmail(c.env.DB, parsed.data.email)
  if (!account) return c.json({ message: RESET_INVALID_MESSAGE }, 400)

  const policy = isHardened(c) ? HARDENED_RESET_POLICY : LAB_RESET_POLICY
  const check = await consumeResetCode(
    c.env.DB,
    account.id,
    parsed.data.code,
    policy,
  )
  if (check !== "ok") return c.json({ message: RESET_INVALID_MESSAGE }, 400)

  await setPassword(c.env.DB, account.id, parsed.data.password)
  await endAllSessionsFor(c, account.id)
  return c.json({ reset: true })
})

app.use("/api/account/*", requireAccount)

app.get("/api/account/registrations", async (c) => {
  return c.json({
    registrations: await listRegistrationsByEmail(
      c.env.DB,
      c.get("organizer").email,
    ),
  })
})

app.put("/api/account/profile", async (c) => {
  const parsed = parseBody(profileSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const me = c.get("organizer")
  // The settings form sends the account id it loaded with.
  const accountId = isHardened(c) ? me.id : (parsed.data.id ?? me.id)

  const result = await updateProfile(c.env.DB, accountId, {
    name: parsed.data.name,
    email: parsed.data.email,
  })
  if (!result.ok) {
    return result.reason === "email_taken"
      ? c.json(
          {
            message: "Another account already uses that email.",
            fields: { email: "Another account already uses that email." },
          },
          409,
        )
      : c.json({ message: "Account not found." }, 404)
  }

  return c.json({ organizer: result.organizer })
})

// Lab mail catcher: disposable inboxes for the hackathon. Out of scope.
app.post("/api/lab/mailboxes", async (c) => {
  return c.json(await createMailbox(c.env.DB), 201)
})

app.get("/api/lab/mailboxes/messages", async (c) => {
  const key = c.req.header("x-mailbox-key")?.trim()
  const mailbox = key ? await readMailbox(c.env.DB, key) : null
  if (!mailbox) return c.json({ message: "Mailbox not found." }, 404)
  return c.json({ ...mailbox, domain: LAB_MAIL_DOMAIN })
})

app.get("/api/participants/me", async (c) => {
  const token = getCookie(c, PARTICIPANT_COOKIE)
  const participant = token
    ? await findParticipantByToken(c.env.DB, token)
    : null
  return c.json({ participant })
})

app.get("/api/participants/stats", async (c) => {
  return c.json({ counts: await teamCounts(c.env.DB) })
})

app.post("/api/participants", async (c) => {
  const blocked = await guard(c, "participant", 30, 60 * 60 * 1000)
  if (blocked) return blocked

  const parsed = parseBody(participantSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const token = getCookie(c, PARTICIPANT_COOKIE)
  const existing = token
    ? await findParticipantByToken(c.env.DB, token)
    : null

  if (existing) {
    const participant = await updateParticipant(
      c.env.DB,
      existing.id,
      parsed.data,
    )
    if (!participant) {
      return c.json({ message: "Could not update your brief." }, 500)
    }
    return c.json({ participant })
  }

  const created = await createParticipant(c.env.DB, parsed.data)
  setCookie(c, PARTICIPANT_COOKIE, created.token, {
    httpOnly: true,
    path: "/",
    sameSite: "Lax",
    maxAge: PARTICIPANT_TTL_MS / 1000,
    secure: cookieIsSecure(c),
  })
  return c.json({ participant: created.participant }, 201)
})

app.put("/api/participants/me", async (c) => {
  const token = getCookie(c, PARTICIPANT_COOKIE)
  const existing = token
    ? await findParticipantByToken(c.env.DB, token)
    : null
  if (!existing) {
    return c.json({ message: "Fill in your name and team first." }, 401)
  }

  const parsed = parseBody(participantSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const participant = await updateParticipant(
    c.env.DB,
    existing.id,
    parsed.data,
  )
  if (!participant) {
    return c.json({ message: "Could not update your brief." }, 500)
  }
  return c.json({ participant })
})

app.use("/api/organizer/*", requireOrganizer)

app.get("/api/organizer/events", async (c) => {
  const organizer = c.get("organizer")
  return c.json({
    events: await listEventsForOrganizer(c.env.DB, organizer.id),
  })
})

app.post("/api/organizer/events", async (c) => {
  const parsed = parseBody(eventSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const date = new Date(parsed.data.date)
  if (date.getTime() < Date.now() - 60_000) {
    return c.json(
      {
        message: "Please check the highlighted fields.",
        fields: { date: "Choose a future date and time." },
      },
      400,
    )
  }

  const event = await createEvent(
    c.env.DB,
    { ...parsed.data, date: date.toISOString() },
    c.get("organizer").id,
  )
  return c.json({ event }, 201)
})

function updateFailure(
  result: Extract<UpdateEventResult, { ok: false }>,
): { status: 404 | 409; message: string } {
  if (result.reason === "not_found") {
    return { status: 404, message: "Event not found." }
  }
  return {
    status: 409,
    message: `Capacity can't be lower than the ${result.registered} ${result.registered === 1 ? "person" : "people"} already registered.`,
  }
}

app.put("/api/organizer/events/:id", async (c) => {
  const id = parseId(c.req.param("id"))
  if (id === null) return c.json({ message: "Event not found." }, 404)

  const parsed = parseBody(eventSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const result = await updateEvent(c.env.DB, id, c.get("organizer").id, {
    ...parsed.data,
    date: new Date(parsed.data.date).toISOString(),
  })
  if (!result.ok) {
    const failure = updateFailure(result)
    return c.json({ message: failure.message }, failure.status)
  }

  return c.json({ event: result.event })
})

app.patch("/api/organizer/events/:id/status", async (c) => {
  const id = parseId(c.req.param("id"))
  if (id === null) return c.json({ message: "Event not found." }, 404)

  const parsed = parseBody(eventStatusSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const event = await setEventStatus(
    c.env.DB,
    id,
    c.get("organizer").id,
    parsed.data.status,
  )
  if (!event) return c.json({ message: "Event not found." }, 404)

  return c.json({ event })
})

app.post("/api/organizer/events/:id/duplicate", async (c) => {
  const id = parseId(c.req.param("id"))
  if (id === null) return c.json({ message: "Event not found." }, 404)

  const event = await duplicateEvent(c.env.DB, id, c.get("organizer").id)
  if (!event) return c.json({ message: "Event not found." }, 404)

  return c.json({ event }, 201)
})

app.delete("/api/organizer/events/:id", async (c) => {
  const id = parseId(c.req.param("id"))
  if (id === null) return c.json({ deleted: true, alreadyGone: true })

  const deleted = await deleteEvent(c.env.DB, id, c.get("organizer").id)
  return c.json({ deleted: true, alreadyGone: !deleted })
})

app.get("/api/organizer/events/:id/guests", async (c) => {
  const id = parseId(c.req.param("id"))
  if (id === null) return c.json({ message: "Event not found." }, 404)

  const event = await findEventForOrganizer(
    c.env.DB,
    id,
    c.get("organizer").id,
  )
  if (!event) return c.json({ message: "Event not found." }, 404)

  const data = await getGuestListForEvent(c.env.DB, event)
  c.header("Cache-Control", "private, no-store")
  return c.json(data)
})

app.post("/api/organizer/events/:id/guests", async (c) => {
  const id = parseId(c.req.param("id"))
  if (id === null) return c.json({ message: "Event not found." }, 404)

  const event = await findEventForOrganizer(
    c.env.DB,
    id,
    c.get("organizer").id,
  )
  if (!event) return c.json({ message: "Event not found." }, 404)

  const parsed = parseBody(guestListAddSchema, await readJson(c))
  if (!parsed.ok) {
    return c.json({ message: parsed.message, fields: parsed.fields }, 400)
  }

  const stats = await addGuestsToEvent(c.env.DB, event.id, parsed.data.emails)
  const data = await getGuestListForEvent(c.env.DB, event)
  return c.json({ ...stats, ...data }, 201)
})

app.delete("/api/organizer/events/:id/guests/:guestId", async (c) => {
  const id = parseId(c.req.param("id"))
  const guestId = parseId(c.req.param("guestId"))
  if (id === null || guestId === null) {
    return c.json({ message: "Guest not found." }, 404)
  }

  const event = await findEventForOrganizer(
    c.env.DB,
    id,
    c.get("organizer").id,
  )
  if (!event) return c.json({ message: "Event not found." }, 404)

  const removed = await removeGuestFromEvent(c.env.DB, event.id, guestId)
  if (!removed) return c.json({ message: "Guest not found." }, 404)

  return c.json({ removed: true })
})

app.get("/api/organizer/events/:id/attendees", async (c) => {
  const id = parseId(c.req.param("id"))
  if (id === null) return c.json({ message: "Event not found." }, 404)

  const event = await findEventForOrganizer(
    c.env.DB,
    id,
    c.get("organizer").id,
  )
  if (!event) return c.json({ message: "Event not found." }, 404)

  const roster = await organizerRoster(c.env.DB, id)
  c.header("Cache-Control", "private, no-store")
  return c.json({ event, ...roster })
})

app.delete("/api/organizer/events/:id/attendees/:registrationId", async (c) => {
  const id = parseId(c.req.param("id"))
  const registrationId = parseId(c.req.param("registrationId"))
  if (!id || !registrationId || !await releaseSeat(c.env.DB, id, registrationId, c.get("organizer").id)) {
    return c.json({ message: "This seat is no longer available to release." }, 404)
  }
  return c.json({ released: true })
})

app.get("/api/organizer/events/:id/analytics", async (c) => {
  const id = parseId(c.req.param("id"))
  if (id === null) return c.json({ message: "Event not found." }, 404)

  const analytics = await getEventAnalyticsForOrganizer(
    c.env.DB,
    id,
    c.get("organizer").id,
  )
  if (!analytics) return c.json({ message: "Event not found." }, 404)

  return c.json({ analytics })
})

app.get("/api/organizer/events/:id/attendees/export", async (c) => {
  const id = parseId(c.req.param("id"))
  if (id === null) return c.json({ message: "Event not found." }, 404)

  const event = await findEventForOrganizer(
    c.env.DB,
    id,
    c.get("organizer").id,
  )
  if (!event) return c.json({ message: "Event not found." }, 404)

  // Always export the event whose ownership was just checked. Never take the
  // id from anywhere else (query string, body), or the check above is moot.
  const csv = attendeesToCsv(await listAttendees(c.env.DB, event.id))
  const slug =
    event.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") ||
    "event"

  return c.body(csv, 200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${slug}-attendees.csv"`,
    // Attendee emails are personal data: never cache, never sniff.
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  })
})

app.get("/api/organizer/participants", async (c) => {
  return c.json({
    participants: await listParticipants(c.env.DB),
    counts: await teamCounts(c.env.DB),
  })
})

app.all("/api/*", (c) => c.json({ message: "Not found." }, 404))

app.onError((error, c) => {
  console.error("[gather] unhandled error:", error)
  return c.json(
    { message: "Something went wrong on our end. Please try again." },
    500,
  )
})

export default app

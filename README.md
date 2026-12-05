# Gather

A small, clean event management app, built for the **AIMeetAbuja hackathon**.
Browse events, reserve a seat with just your name and email, and manage
everything from an organizer dashboard.

The hackathon has four teams — development, cyber security, automation, and
creatives. A **Team brief** button opens a short form, then shows the brief for
the team you picked. The choice is saved in the browser and in D1, so the brief
stays available on return visits.

> **Hackathon pen-test build:** production is intentionally running with the
> security hardening switched off so the cyber-security team has real findings.
> The demo account `organizer@gather.local` / `organizer` is active and shown on
> the login page. Do not use this build with real attendee data. Set
> `HARDENED = "true"` in `wrangler.toml` to restore the hardened app. Full
> checklist: [docs/security-lab.md](docs/security-lab.md).

## Stack

| Layer      | Choice                                              |
| ---------- | --------------------------------------------------- |
| Frontend   | React 18, Vite, Tailwind CSS, shadcn/ui primitives  |
| API        | Hono on Cloudflare Workers                          |
| Database   | Cloudflare D1 (SQLite), with numbered SQL migrations |
| Passwords  | PBKDF2-SHA256 (WebCrypto) with per-account salt     |
| Sessions   | Random 256-bit token, SHA-256 hashed at rest in D1  |

## Local development

Requirements: Node.js 20+ and a Cloudflare account (the free plan is enough).

```bash
npm install
npm run dev          # applies local D1 schema + seed, then starts API :8788 and UI :5173
```

If you prefer to run the steps separately, `npm run db:local` then
`npm run dev:api` and `npm run dev:web`.

Open **http://localhost:5173**.

The seed adds 5 organizers, 17 events (upcoming and past), 582 registrations,
and 24 team sign-ups. The lab demo account is `organizer@gather.local` /
`organizer`. The same values are written to `data/seed-credentials.json`
(git-ignored).

To rebuild the local database from scratch:

```bash
npm run db:reset && npm run db:local
```

## Cloudflare D1

The database binding lives in `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "gather"
database_id = "..."
```

Apply schema and seed data:

```bash
npm run db:remote     # wrangler d1 migrations apply --remote
```

Regenerate the seed SQL after changing `scripts/build-seed.mjs`:

```bash
npm run db:seed:build
```

Migrations are append-only. Add a new numbered file instead of editing one
that has already been applied.

## Deploy

```bash
npm run deploy        # builds the frontend, then deploys the Worker
```

Wrangler prints the `*.workers.dev` URL. Static assets are served by Cloudflare
Assets; only `/api/*` wakes the Worker. Security headers for static files live
in `public/_headers`.

## Scripts

| Command              | What it does                                      |
| -------------------- | ------------------------------------------------- |
| `npm run dev`        | Run the Worker API and Vite dev server together   |
| `npm run db:local`   | Apply migrations to the local D1 database          |
| `npm run db:remote`  | Apply schema + seed to the remote D1 database     |
| `npm run db:reset`   | Delete local D1 state                             |
| `npm run db:seed:build` | Regenerate `migrations/0002_seed.sql`          |
| `npm run build`      | Build the frontend into `dist/`                   |
| `npm run deploy`     | Build and deploy to Cloudflare Workers            |
| `npm run typecheck`  | Type-check the whole project                      |
| `npm test`           | Run unit and local D1 integration tests            |
| `npm run check`      | Typecheck, test, and build                        |

## API

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | — | Health + D1 check |
| GET | `/api/config` | — | Whether the hardened build is active |
| GET | `/api/events` | — | Upcoming events (`?includePast=true` for all) |
| GET | `/api/events/:id` | — | One event |
| POST | `/api/events/:id/registrations` | — | Reserve a seat or join the waitlist (once per event and email) |
| GET | `/api/events/:id/waitlist-status` | guest receipt cookie | Queue position or promotion confirmation |
| GET | `/api/participants/me` | cookie | Current team brief |
| POST | `/api/participants` | — | Create or update a team brief |
| PUT | `/api/participants/me` | cookie | Change name or team |
| GET | `/api/participants/stats` | — | Team totals |
| GET | `/api/auth/session` | — | Current organizer |
| POST | `/api/auth/signup` / `login` / `logout` | — | Account auth (signup creates an attendee) |
| POST | `/api/auth/forgot-password` / `reset-password` | — | Email a reset code, then set a new password |
| GET | `/api/account/registrations` | account | Seats reserved with your email |
| PUT | `/api/account/profile` | account | Update your name and email |
| POST/GET | `/api/lab/mailboxes` / `mailboxes/messages` | key | Disposable lab inbox (out of scope) |
| GET/POST | `/api/organizer/events` | session | List / create own events |
| PUT/DELETE | `/api/organizer/events/:id` | session | Update / delete own event |
| GET | `/api/organizer/events/:id/attendees` | session | Confirmed attendees and ordered waitlist for an owned event |
| DELETE | `/api/organizer/events/:id/attendees/:registrationId` | session | Release one confirmed seat for an upcoming owned event |
| GET | `/api/organizer/events/:id/attendees/export` | session | Attendee list as CSV |
| GET | `/api/organizer/participants` | session | Team briefs and totals |

## Safety properties

The behaviours below are split by build. **Production currently runs
`HARDENED = "false"`** for the pen-test exercise; the security team is expected
to find the missing controls. See [docs/security-lab.md](docs/security-lab.md).

Always true, in both builds:

- Admission checks capacity and saves the seat or waitlist entry in one D1 batch.
  When a seat is released or capacity increases, D1 promotes waiting guests in
  arrival order within the same write. Waiting guests can reopen the event page
  in the browser they used to join and see their position or confirmation.
- Capacity cannot be edited below the number of people already registered.
- Accounts have a role; signup creates an attendee, and the organizer area is
  gated on the organizer role.
- Event registration and organizer access are scoped in SQL, not only in the UI.
- Repeating a registration returns 200 with `alreadyRegistered: true` instead of
  a misleading error.
- Repeating an event delete returns 200, so a lost response does not look like failure.
- SQL is parameterized, React escapes user text, and there is no raw HTML
  rendering.
- Passwords use PBKDF2-SHA256 with a per-account salt.

Only in the hardened build (`HARDENED = "true"`):

- Request bodies are capped at 48 KB.
- Login, signup, and team-brief endpoints are rate limited through D1.
- Unknown emails still pay for a password check, so login timing does not reveal
  which addresses exist.
- `Secure` cookies are set automatically on HTTPS, and every response carries
  `nosniff`, `frame-ancestors 'none'`, a strict CSP, and HSTS.
- The demo account is not displayed and should not have a known password.

## Project layout

```
server/
  worker.ts       Worker entry
  app.ts          Hono routes and middleware
  d1.ts           D1 query helpers and bindings types
  events.ts       Event + registration rules
  organizers.ts   Organizer accounts
  auth.ts         D1-backed sessions
  participants.ts Team briefs
  organizers.ts   Organizer accounts and profiles
  passwords.ts    PBKDF2 hashing
  rate-limit.ts   Shared fixed-window limiter
  recovery.ts     Password-reset codes
  mail.ts         Lab mail catcher + disposable inboxes
  validation.ts   Zod schemas
shared/
  types.ts        Shapes used by both sides
  briefs.ts       The four team briefs
src/
  pages/          Landing, events, detail, auth, organizer, 404
  components/     Cards, forms, dialogs, layout, team brief
  lib/            API client, sessions, participant context, formatting
migrations/
  0001_init.sql   Schema, indexes, capacity triggers
  0002_seed.sql   Generated demo data
  0003_accounts_and_recovery.sql  Roles, reset codes, lab mail
  0004_event_status.sql  Draft and published events
  0005_event_waitlist.sql  Queue, guest receipts and promotion triggers
  0006_waitlist_publication.sql  Pause promotions while an event is a draft
  0007_referrals.sql  Attendee invitation links and referral tracking
  0008_self_service_cancellation.sql  Private self-service cancellation tokens
  0009_analytics_index.sql  Composite index for per-event analytics
  0010_private_events.sql  Private invite-only events and guest lists
scripts/
  build-seed.mjs  Seed generator
```

## Notes

- This is a hackathon app with demo data. Replace the seeded credentials and
  review the security notes before using it for real attendee data.
- D1 is a single-writer database. The schema is designed for that model; no
  long interactive transactions are used.
- Unit tests cover validation and brief content. The API was exercised against
  local D1 with curl for auth, rate limiting, body limits, registration
  idempotency, full events, and organizer scoping.

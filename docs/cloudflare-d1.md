# Why Gather runs on Cloudflare Workers + D1

## The problem

The app started as a Node server with a local SQLite file (`better-sqlite3`).
That works on one laptop and nowhere else. For a hackathon, four teams need one
shared app, one shared database, and no server to babysit.

## The change

| Before | After |
| --- | --- |
| Node + `@hono/node-server` | Hono on Cloudflare Workers |
| `better-sqlite3`, synchronous queries | D1, asynchronous queries |
| `scryptSync` (blocks the event loop) | PBKDF2-SHA256 via WebCrypto |
| Sessions in an in-memory `Map` | Sessions in D1, tokens hashed at rest |
| Schema created at startup | Numbered SQL migrations |
| Three seed events | 17 events, 582 registrations, 24 team sign-ups |
| Local file only | Shared remote D1 database |

## Why Workers and not “Node + D1 over HTTP”

D1 has two access paths: a native binding inside a Worker, or the HTTP API from
anywhere. The HTTP path needs an account id, a database id, and an API token in
the server environment. Every query becomes a network round trip, and a
misconfigured deployment can silently fall back to a local file.

The Worker binding is the intended path: no runtime token, no network hop
between the app and the database, and the free tier covers a hackathon. Static
files are served by Cloudflare Assets, so only `/api/*` wakes the Worker.

## Why the data looks the way it does

- **No interactive transactions.** D1 is a single-writer database. The
  registration path uses a D1 batch to reserve a seat or record a waitlist entry.
  Triggers fill released seats in queue order and enforce the capacity limit.
- **Sessions live in D1.** In-memory sessions vanish when a Worker isolate
  restarts. The cookie holds a random 256-bit token; D1 stores only its SHA-256
  hash.
- **PBKDF2 at 25,000 iterations.** It is fast enough for the Workers free CPU
  budget and still far better than a plain hash. Raise the iteration count on a
  paid plan.
- **Seed SQL is generated.** `scripts/build-seed.mjs` computes password hashes
  and writes idempotent `INSERT OR IGNORE` statements. Demo credentials go to
  `data/seed-credentials.json`, which is git-ignored. The hackathon lab build
  intentionally uses a known demo password and shows it on the login page; the
  hardened build removes that. See [security-lab.md](security-lab.md).

## What this does not cover

- Event creation is still not idempotent: a retried POST can create two events.
  A client-generated key would fix it; it was left out to keep the API small.
- Deleting an event still removes its registrations with no archive or notice.
  That is a product decision, not a database limitation.
- There is no email delivery, so there are no reminders, receipts, or cancellation
  links. Those are in the development team's brief.
- Unit tests cover validation and brief content. The API was checked against
  local D1 with curl, not with an automated integration suite.

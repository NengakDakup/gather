# Hackathon security lab

This build is deliberately **not hardened**. The security team needs real
findings for the pen-test exercise, so the controls added after the engineering
review are switched off in production.

The code still contains the hardened paths. A single flag restores them.

## What is deliberately relaxed

| Control | Current behaviour |
| --- | --- |
| Security headers | API responses do not send CSP, `nosniff`, `X-Frame-Options`, referrer policy, permissions policy, HSTS, or `no-store`. Static responses have no `_headers` file. |
| Request size | The 48 KB body limit is not applied. |
| Rate limiting | Login, signup, and team-brief endpoints have no shared counter. |
| Session cookie | The app does not request `Secure`. Cloudflare's edge may add it on HTTPS, so verify the raw app behaviour locally. |
| Login timing | Unknown emails return before the dummy password check. |
| Demo account | `organizer@gather.local` / `organizer` is active and displayed on the login page. |
| Session storage | Sessions are still in D1 (this was a reliability change, not a security fix). |

## Added attack surface for this build

This build also ships new account and self-service features. They are **in
scope** and each hides at least one application-logic flaw for the security team
to find. The flaws are not listed here on purpose — finding and proving them is
the exercise. All of them are closed when `HARDENED = "true"`.

| Feature | Where to look |
| --- | --- |
| Account roles | Signup now creates an *attendee*; organizers have elevated access. `/account` vs `/organizer`. |
| Event sorting | `?sort=` and `?order=` on `GET /api/events` and the events page dropdown. |
| Password reset | `POST /api/auth/forgot-password` and `/reset-password`, UI at `/forgot-password`. |
| Profile settings | `PUT /api/account/profile`, UI on `/account`. |

The **lab inbox** at `/inbox` (API: `POST /api/lab/mailboxes`,
`GET /api/lab/mailboxes/messages`) is test infrastructure, **out of scope**. It
only exists because the lab has no real email provider: it hands you a disposable
`@inbox.gather.lab` address and shows mail sent to *that* address only. Use it to
receive password-reset codes for addresses you control. Do not report the inbox
itself.

## What is still in place

- Parameterized SQL everywhere.
- React escaping; no raw HTML rendering.
- Organizer ownership checks on events and attendees.
- Attendee CSV export: scoped to the organizer's own event and protected
  against spreadsheet formula injection in both modes (dev-team brief, task 8).
- Capacity safety (conditional insert + D1 trigger).
- Password hashing with PBKDF2 and a per-account salt.
- Input validation with Zod.
- D1-only database access (no public database endpoint).
- A 12-hour session expiry.
- The lab inbox only returns mail for a mailbox whose random key the caller
  holds; it never exposes another account's real mailbox.

These are intentionally left correct so the security team can report both
findings and passes, and so a mistake in one area does not expose the whole app.

## Restore the hardened build after the hackathon

1. In `wrangler.toml`, set:

   ```toml
   HARDENED = "true"
   ```

2. Restore the static security headers:

   ```bash
   cp docs/_headers.hardened public/_headers
   ```

3. Remove the known demo password from the seed. In `scripts/build-seed.mjs`,
   replace the demo credentials with a generated password, then regenerate and
   update the demo row. The safest option is to delete the demo organizer and
   publish the app with no seeded account.

4. Run:

   ```bash
   npm run check
   npm run deploy
   ```

5. Confirm the API no longer returns the demo credentials and the login page no
   longer displays them.

## Hardened behaviours by flag

| `HARDENED` | Behaviour |
| --- | --- |
| `"false"` | Weak lab build. This is what production currently runs. |
| missing or any other value | Hardened build. Safe default. |

Do not use this branch with real attendee data.

## Edge behaviour to know about

Cloudflare sits in front of the Worker. In testing, the edge:

- added `Secure` to the session cookie even though the app did not request it;
- returned `403` after repeated login attempts before the app saw them.

That is real protection, but it hides the app-level weaknesses from a
single-IP test. For the rate-limit and cookie findings, run the app locally with
`npm run dev`, or test from several source addresses and report the edge
behaviour separately.

# Changelog

## Unreleased — gate hardening

Fixes gate bypasses found in a self-audit of 1.0.0:

- Risk escalation from changed paths (`validate --changed-from BASE`, `changes` command). Declared tier and flags can no longer hide auth, payment, migration or similar changes.
- Approvals (`P-06`, waivers, task owner) must match an allowlist in `docs/rpi/APPROVERS`. Approver names matching AI/system identities are rejected by name, not only by four phrases.
- Evidence is bound by `sha256`; edits after recording fail. `I-02` requires a captured command run via `rpi.py run`.
- `validate` defaults to the release gate. `status` and `validate` exit nonzero when NOT READY.
- Waivers expire within 30 days.
- `validate_skill.py` checks `MANIFEST.sha256` hashes and reports unlisted files. Manifest regenerated; `.gitignore` and `.github/workflows/ci.yml` restored (tests, bundle check, and risk-record gate on pull requests).
- Regression tests for each bypass (25 tests).

Still not enforced by this CLI: that the captured runs are genuine (CI must re-run them) and that approvers are real (CODEOWNERS and GitHub review).

## 1.0.0 — 2026-10-17

- Initial portable Agent Skills implementation of Research → Plan → Implement.
- Three adaptive risk tiers: patch, standard, critical.
- Progressive disclosure through 15 domain/reference documents.
- 20 machine-readable phase checks across research, plan, implement and release.
- Risk escalation, non-waivable checks, path-bounded evidence validation and waiver expiry checks.
- Eight reusable engineering templates plus a traceability CSV.
- Standard-library Python CLI, sanity validator and adversarial tests.
- Explicit caveat: automated gate bookkeeping is not proof of secure software, approvals, compliance or production deployment.

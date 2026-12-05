#!/usr/bin/env python3
"""Adversarial tests for bookkeeping gate behavior. Run: python3 -m unittest discover -s scripts"""
import contextlib
import datetime as dt
import io
import json
import tempfile
import unittest
from pathlib import Path

import rpi

APPROVER = "Jane Reviewer"
TASK = "Fix test invoice idempotency"
SLUG = "fix-test-invoice-idempotency"


class RPITests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.record = rpi.initialize(self.root, TASK, "standard")
        (self.root / "docs" / "rpi" / "APPROVERS").write_text(
            f"{APPROVER}  # human reviewer\nEngineering maintainer\n", encoding="utf-8")
        self.data = json.loads(self.record.read_text(encoding="utf-8"))
        self.data["task"]["owner"] = "Engineering maintainer"
        self.save()

    def save(self):
        self.record.write_text(json.dumps(self.data, indent=2), encoding="utf-8")

    def add_file(self, rel, text="Command result: 0\n"):
        target = self.root / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
        return rel

    def evidence(self, rel, note="Test fixture evidence", run=None):
        entry = {"path": rel, "note": note, "sha256": rpi.sha256_file(self.root / rel)}
        if run is not None:
            entry["run"] = run
        return entry

    def pass_checks(self, through="implement"):
        rel = self.add_file(f"docs/rpi/{SLUG}/proof/observed.txt")
        gates = rpi.spec()
        max_phase = gates["phases"].index(through)
        for check in gates["checks"]:
            if self.data["task"]["tier"] in check["tiers"] and gates["phases"].index(check["phase"]) <= max_phase:
                evidence = [self.evidence(rel)]
                if check["id"] in rpi.RUN_REQUIRED_CHECKS:
                    evidence.append(self.evidence(rel, "captured run", {"command": "fixture", "exit_code": 0}))
                entry = {"status": "pass", "note": "Actual artifacts require human review",
                         "evidence": evidence, "waiver": None}
                if check["id"] in rpi.HUMAN_APPROVAL_CHECKS:
                    entry["approval"] = {"approved_by": APPROVER}
                self.data["checks"][check["id"]] = entry
        self.save()

    def issues(self, phase="implement", changed=None):
        return rpi.evaluate(self.record, phase, changed)[0]

    def test_fresh_record_cannot_claim_readiness(self):
        issues, counters = rpi.evaluate(self.record, "research")
        self.assertTrue(issues)
        self.assertGreater(counters["pending"], 0)

    def test_filled_record_structurally_passes(self):
        self.pass_checks()
        self.assertEqual(self.issues("implement"), [])
        self.assertTrue(any("D-" in issue for issue in self.issues("release")))

    def test_validate_defaults_to_release_gate(self):
        self.pass_checks()
        with contextlib.redirect_stdout(io.StringIO()):
            code = rpi.main(["validate", "--record", str(self.record)])
        self.assertEqual(code, 1, "release checks must be enforced by default")

    def test_status_nonzero_when_not_ready(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(rpi.main(["status", "--record", str(self.record)]), 1)

    def test_no_empty_evidence(self):
        self.pass_checks()
        self.data["checks"]["I-02"]["evidence"] = []
        self.save()
        self.assertTrue(any("I-02" in issue for issue in self.issues()))

    def test_missing_and_traversal_evidence(self):
        self.pass_checks()
        self.data["checks"]["R-01"]["evidence"] = [{"path": "../../outside.txt", "note": "invalid", "sha256": "x"}]
        self.save()
        self.assertTrue(any("outside project" in issue for issue in self.issues("research")))
        self.data["checks"]["R-01"]["evidence"] = [{"path": "does-not-exist", "note": "invalid", "sha256": "x"}]
        self.save()
        self.assertTrue(any("missing/empty" in issue for issue in self.issues("research")))

    def test_evidence_changed_after_recording_rejected(self):
        self.pass_checks()
        (self.root / f"docs/rpi/{SLUG}/proof/observed.txt").write_text("edited afterwards\n", encoding="utf-8")
        self.assertTrue(any("changed since recording" in issue for issue in self.issues("research")))

    def test_evidence_without_hash_rejected(self):
        self.pass_checks()
        del self.data["checks"]["R-01"]["evidence"][0]["sha256"]
        self.save()
        self.assertTrue(any("R-01" in issue for issue in self.issues("research")))

    def test_any_project_file_is_not_enough_for_run_check(self):
        # Probe 6 from the audit: a LICENSE file cannot prove that tests ran.
        self.pass_checks()
        rel = self.add_file("LICENSE", "Apache\n")
        self.data["checks"]["I-02"]["evidence"] = [self.evidence(rel, "tests ran")]
        self.save()
        self.assertTrue(any("captured command run" in issue for issue in self.issues()))

    def test_nonwaivable_check(self):
        self.pass_checks()
        self.data["checks"]["R-01"] = {"status": "waived", "waiver": {
            "reason": "We want to ship this without data", "approved_by": APPROVER,
            "expires": (dt.date.today() + dt.timedelta(days=7)).isoformat()}}
        self.save()
        self.assertTrue(any("never be waived" in issue for issue in self.issues("research")))

    def test_waiver_rules(self):
        self.pass_checks()
        item = self.data["checks"]["R-04"]
        item["status"] = "waived"
        item["waiver"] = {"reason": "Existing contract cannot be changed in this iteration",
                          "approved_by": APPROVER,
                          "expires": (dt.date.today() + dt.timedelta(days=14)).isoformat()}
        self.save()
        self.assertEqual(self.issues("research"), [])
        item["waiver"]["expires"] = "2000-01-01"
        self.save()
        self.assertTrue(any("expired" in issue for issue in self.issues("research")))
        item["waiver"]["expires"] = "2099-01-01"
        self.save()
        self.assertTrue(any("more than 30 days" in issue for issue in self.issues("research")))

    def test_ai_identities_cannot_approve_waivers(self):
        for name in ["ChatGPT", "Claude Haiku 5.5", "gpt-4o", "Copilot", "Codex", "AI agent", "bot-7"]:
            self.pass_checks()
            self.data["checks"]["R-04"] = {"status": "waived", "waiver": {
                "reason": "Accepting the risk for this iteration",
                "approved_by": name,
                "expires": (dt.date.today() + dt.timedelta(days=7)).isoformat()}}
            self.save()
            self.assertTrue(any("R-04" in i and "cannot approve" in i for i in self.issues("research")), name)

    def test_waiver_approver_must_be_on_allowlist(self):
        self.pass_checks()
        self.data["checks"]["R-04"] = {"status": "waived", "waiver": {
            "reason": "Accepting the risk for this iteration",
            "approved_by": "Totally Real Person",
            "expires": (dt.date.today() + dt.timedelta(days=7)).isoformat()}}
        self.save()
        self.assertTrue(any("not listed" in i for i in self.issues("research")))

    def test_ai_or_unlisted_owner_rejected(self):
        self.pass_checks()
        self.data["task"]["owner"] = "Claude"
        self.save()
        self.assertTrue(any("AI or system identity" in i for i in self.issues()))
        self.data["task"]["owner"] = "Random Person"
        self.save()
        self.assertTrue(any("not listed" in i for i in self.issues()))

    def test_critical_risk_flags_require_tier_upgrade(self):
        self.pass_checks()
        self.data["task"]["risk_flags"] = ["payments"]
        self.save()
        self.assertTrue(any("promote" in issue for issue in self.issues()))

    def test_changed_paths_escalate_patch_tier(self):
        # Probe 1 from the audit: auth change declared as patch with no flags.
        self.pass_checks()
        self.data["task"]["tier"] = "patch"
        self.data["task"]["risk_flags"] = []
        self.save()
        issues = self.issues(changed=["src/auth/session.py"])
        self.assertTrue(any("undeclared risk flags: auth" in i for i in issues), issues)
        self.assertTrue(any("promote" in i for i in issues), issues)
        self.assertEqual(self.issues(changed=["docs/readme.md"]), [])

    def test_critical_human_approval_cannot_be_a_file(self):
        # Probe 2 from the audit: P-06 proven by an agent-written approval.txt.
        self.data["task"]["tier"] = "critical"
        self.data["task"]["risk_flags"] = ["auth"]
        self.save()
        self.pass_checks("research")
        self.data["checks"]["P-06"] = {"status": "pass", "waiver": None,
                                       "evidence": [self.evidence(self.add_file("approval.txt", "Approved by the CISO\n"))]}
        self.save()
        self.assertTrue(any("P-06" in i and "approval.approved_by" in i for i in self.issues("plan")))
        self.data["checks"]["P-06"]["approval"] = {"approved_by": APPROVER}
        self.save()
        self.assertFalse(any("P-06" in i for i in self.issues("plan")))

    def test_critical_gate_has_human_approval_and_security(self):
        self.data["task"]["tier"] = "critical"
        self.data["task"]["risk_flags"] = ["payments"]
        self.save()
        self.pass_checks("research")
        issues = self.issues("plan")
        self.assertTrue(any("P-06" in issue for issue in issues))
        self.assertTrue(any("P-05" in issue for issue in issues))

    def test_run_capture_satisfies_i02(self):
        self.pass_checks()
        self.data["checks"]["I-02"]["evidence"] = []
        self.save()
        with contextlib.redirect_stdout(io.StringIO()):
            code = rpi.main(["run", "--record", str(self.record), "--check", "I-02",
                             "--", "python3", "-c", "print('ok')"])
        self.assertEqual(code, 0)
        self.data = json.loads(self.record.read_text(encoding="utf-8"))
        entry = self.data["checks"]["I-02"]["evidence"][-1]
        self.assertEqual(entry["run"]["exit_code"], 0)
        self.assertEqual(entry["sha256"], rpi.sha256_file(self.root / entry["path"]))
        self.assertFalse(any("I-02" in i for i in self.issues()))

    def test_failing_run_is_recorded_as_failure(self):
        with contextlib.redirect_stdout(io.StringIO()):
            code = rpi.main(["run", "--record", str(self.record), "--check", "I-02",
                             "--", "python3", "-c", "raise SystemExit(3)"])
        self.assertEqual(code, 3)
        self.data = json.loads(self.record.read_text(encoding="utf-8"))
        self.assertEqual(self.data["checks"]["I-02"]["evidence"][-1]["run"]["exit_code"], 3)

    def test_existing_record_never_overwritten(self):
        with self.assertRaises(ValueError):
            rpi.initialize(self.root, TASK, "standard")

    def test_invalid_record_location_rejected(self):
        fake = self.root / "evidence.json"
        fake.write_text(self.record.read_text(encoding="utf-8"), encoding="utf-8")
        with self.assertRaises(ValueError):
            rpi.evaluate(fake, "research")

    def test_slug_no_traversal(self):
        self.assertEqual(rpi.slugify("../../paid? invoice"), "paid-invoice")
        with self.assertRaises(ValueError):
            rpi.slugify("🫥?!")

    def test_bad_owner_blocks_even_fully_passing(self):
        self.pass_checks()
        self.data["task"]["owner"] = ""
        self.save()
        self.assertTrue(any("accountable owner" in issue for issue in self.issues()))

    def test_risk_path_mapping(self):
        self.assertEqual(rpi.risk_flags_for_paths(["api/Payments/charge.py"]), {"payments"})
        self.assertEqual(rpi.risk_flags_for_paths(["db/migrations/0042.sql"]), {"production-migration"})
        self.assertEqual(rpi.risk_flags_for_paths(["docs/intro.md"]), set())


if __name__ == "__main__":
    unittest.main()

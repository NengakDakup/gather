#!/usr/bin/env python3
"""RPI evidence bookkeeping CLI.

Checks records, hashed evidence files, captured command runs, approver allowlists and
changed-path risk escalation. It is NOT a security scanner and NOT proof that an approval
is genuine: the agent that does the work also writes the record. The remaining trust gap
is closed outside this file by CI (re-running captured commands) and CODEOWNERS review of
docs/rpi/APPROVERS and the records themselves.

Python 3.9+ standard library only. Paths in records are relative to the project root,
which is inferred from docs/rpi/<task>/evidence.json.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import shlex
import subprocess
import sys
import unicodedata
from pathlib import Path
from typing import Any

SKILL_ROOT = Path(__file__).resolve().parents[1]
GATES_FILE = SKILL_ROOT / "references" / "gates.json"
TEMPLATE_ROOT = SKILL_ROOT / "assets" / "templates"
HIGH_RISK = {"auth", "payments", "pii", "production-migration", "cross-tenant",
             "destructive", "regulated", "agent-write", "safety", "high-scale"}
STATUSES = {"pending", "pass", "fail", "blocked", "waived"}
MAX_WAIVER_DAYS = 30
APPROVERS_FILE = "docs/rpi/APPROVERS"
HUMAN_APPROVAL_CHECKS = {"P-06"}   # pass requires approval.approved_by from APPROVERS_FILE
RUN_REQUIRED_CHECKS = {"I-02"}     # pass requires a captured command run with exit_code 0
# Substring heuristics over changed paths. Deliberately fail-closed: over-matching
# forces a human to look; under-matching is the dangerous direction.
PATH_RISK = {
    "auth": r"auth|login|session|token|password|oauth|jwt|permission|rbac|acl|secret|credential|crypto",
    "payments": r"payment|billing|invoice|ledger|stripe|checkout|refund|webhook",
    "pii": r"\bpii\b|personal|gdpr|customer|patient",
    "production-migration": r"migrat|schema|alembic|flyway",
    "destructive": r"delete|purge|destroy|drop[_-]?table|truncate",
    "cross-tenant": r"tenant|organi[sz]ation|org[_-]?scope",
    "agent-write": r"agent|tool[_-]?def|\bmcp\b",
}
AI_IDENTITY = re.compile(
    r"\b(claude|anthropic|chatgpt|openai|gpt|gemini|copilot|codex|llm|ai|bot|agent|"
    r"assistant|haiku|sonnet|opus|fable|automated|self|system)\b", re.IGNORECASE)


def load_json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ValueError(f"Cannot read JSON {path}: {exc}") from exc
    if not isinstance(data, dict):
        raise ValueError(f"Expected JSON object: {path}")
    return data


def spec() -> dict[str, Any]:
    return load_json(GATES_FILE)


def slugify(value: str) -> str:
    plain = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", plain.lower()).strip("-")[:72].strip("-")
    if not slug:
        raise ValueError("Task needs letters or numbers to form a safe directory name")
    return slug


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def is_ai_identity(name: Any) -> bool:
    return isinstance(name, str) and bool(AI_IDENTITY.search(name))


def load_approvers(project: Path) -> set[str]:
    path = project / APPROVERS_FILE
    if not path.is_file():
        return set()
    names: set[str] = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        entry = line.split("#", 1)[0].strip()
        if entry:
            names.add(entry)
    return names


def risk_flags_for_paths(paths: list[str]) -> set[str]:
    found: set[str] = set()
    for path in paths:
        lowered = path.lower()
        for flag, pattern in PATH_RISK.items():
            if re.search(pattern, lowered):
                found.add(flag)
    return found


def changed_paths_from_git(project: Path, base: str) -> list[str]:
    proc = subprocess.run(
        ["git", "-C", str(project), "diff", "--name-only", f"{base}...HEAD"],
        capture_output=True, text=True)
    if proc.returncode != 0:
        raise ValueError(f"git diff against {base} failed: {proc.stderr.strip()}")
    return [line for line in proc.stdout.splitlines() if line.strip()]


def initialize(project: Path, task: str, tier: str) -> Path:
    project = project.expanduser().resolve()
    if not project.is_dir():
        raise ValueError(f"Project directory does not exist: {project}")
    if tier not in spec()["tiers"]:
        raise ValueError(f"Invalid risk tier: {tier}")
    target = project / "docs" / "rpi" / slugify(task)
    if target.exists():
        raise ValueError(f"Task record already exists; refusing to overwrite: {target}")
    target.mkdir(parents=True)
    today = dt.date.today().isoformat()
    for name in ("research", "plan", "implementation", "release"):
        source = TEMPLATE_ROOT / f"{name}.md"
        content = source.read_text(encoding="utf-8").replace("{{TASK_TITLE}}", task) \
            .replace("{{TIER}}", tier).replace("{{DATE}}", today)
        (target / f"{name}.md").write_text(content, encoding="utf-8")
    (target / "traceability.csv").write_bytes((TEMPLATE_ROOT / "traceability.csv").read_bytes())
    (target / "proof").mkdir()
    checks = {
        check["id"]: {"status": "pending", "evidence": [], "note": "", "waiver": None}
        for check in spec()["checks"]
    }
    record = {
        "schema_version": 1,
        "task": {"id": slugify(task), "title": task, "tier": tier,
                 "created": today, "owner": "", "risk_flags": []},
        "checks": checks,
        "note": "Record actual output and human approvals; do not set a check to pass by assumption."
    }
    location = target / "evidence.json"
    location.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return location


def project_for_record(record_path: Path) -> Path:
    record_path = record_path.expanduser().resolve()
    # docs/rpi/<task>/evidence.json => project root is parents[3]
    if record_path.name != "evidence.json" or record_path.parent.parent.name != "rpi" \
            or record_path.parent.parent.parent.name != "docs":
        raise ValueError("Expected record at <project>/docs/rpi/<task>/evidence.json")
    return record_path.parents[3]


def proof_path(value: str, project: Path) -> Path | None:
    if not isinstance(value, str) or not value.strip():
        return None
    relative = Path(value)
    if relative.is_absolute() or ".." in relative.parts:
        return None
    try:
        location = (project / relative).resolve()
        location.relative_to(project.resolve())
    except (ValueError, OSError):
        return None
    if location.name == "evidence.json" or not location.is_file():
        return None
    try:
        if location.stat().st_size == 0:
            return None
    except OSError:
        return None
    return location


def evaluate(record_path: Path, phase: str,
             changed_paths: list[str] | None = None) -> tuple[list[str], dict[str, int]]:
    gates = spec()
    if phase not in gates["phases"]:
        raise ValueError(f"Unknown phase: {phase}")
    data = load_json(record_path)
    project = project_for_record(record_path)
    approvers = load_approvers(project)
    today = dt.date.today()
    errors: list[str] = []
    counters = {"pass": 0, "waived": 0, "pending": 0, "fail": 0, "blocked": 0}
    task = data.get("task")
    if data.get("schema_version") != gates["schema_version"]:
        errors.append("Record schema_version is unsupported")
    if not isinstance(task, dict) or task.get("tier") not in gates["tiers"]:
        raise ValueError("Record task.tier must be patch, standard, or critical")
    tier = task["tier"]
    if not str(task.get("title", "")).strip():
        errors.append("Task has no title")
    owner = str(task.get("owner", "")).strip()
    if not owner:
        errors.append("Task has no accountable owner (task.owner)")
    elif is_ai_identity(owner):
        errors.append("task.owner cannot be an AI or system identity")
    elif approvers and owner not in approvers:
        errors.append(f"task.owner is not listed in {APPROVERS_FILE}")
    flags = task.get("risk_flags", [])
    if not isinstance(flags, list) or any(not isinstance(flag, str) for flag in flags):
        errors.append("risk_flags must be a list of strings")
        flags = []
    unknown_flags = set(flags) - HIGH_RISK
    if unknown_flags:
        errors.append(f"Unknown risk flags: {', '.join(sorted(unknown_flags))}")
    if tier != "critical" and set(flags) & HIGH_RISK:
        errors.append("Critical risk flags present; promote task.tier to critical")
    if changed_paths is not None:
        implied = risk_flags_for_paths(changed_paths)
        undeclared = implied - set(flags)
        if undeclared:
            errors.append("Changed paths imply undeclared risk flags: "
                          f"{', '.join(sorted(undeclared))}")
        if implied and tier != "critical":
            errors.append("Changed paths touch critical-risk areas "
                          f"({', '.join(sorted(implied))}); promote task.tier to critical")
    if not isinstance(data.get("checks"), dict):
        raise ValueError("Record checks must be a JSON object keyed by check ID")
    entries = data["checks"]
    max_phase = gates["phases"].index(phase)
    for check in gates["checks"]:
        if tier not in check["tiers"] or gates["phases"].index(check["phase"]) > max_phase:
            continue
        check_id = check["id"]
        item = entries.get(check_id)
        if not isinstance(item, dict):
            errors.append(f"{check_id}: missing check object")
            continue
        status = item.get("status")
        if status not in STATUSES:
            errors.append(f"{check_id}: unknown status {status!r}")
            continue
        counters[status] += 1
        if status in ("pending", "fail", "blocked"):
            errors.append(f"{check_id}: {check['label']} is {status}")
            continue
        if status == "waived":
            if not check["waivable"]:
                errors.append(f"{check_id}: this check may never be waived")
                continue
            waiver = item.get("waiver")
            if not isinstance(waiver, dict):
                errors.append(f"{check_id}: waiver requires reason, approved_by, expires")
                continue
            reason = waiver.get("reason", "")
            approver = waiver.get("approved_by", "")
            expires = waiver.get("expires", "")
            if not isinstance(reason, str) or len(reason.strip()) < 12:
                errors.append(f"{check_id}: waiver reason must be substantive (>=12 chars)")
            if not isinstance(approver, str) or len(approver.strip()) < 3:
                errors.append(f"{check_id}: waiver requires an accountable approver")
            elif is_ai_identity(approver):
                errors.append(f"{check_id}: an AI or system identity cannot approve a waiver")
            elif approver not in approvers:
                errors.append(f"{check_id}: waiver approver is not listed in {APPROVERS_FILE}")
            try:
                expiry = dt.date.fromisoformat(expires)
            except (TypeError, ValueError):
                errors.append(f"{check_id}: waiver expires must be YYYY-MM-DD")
                continue
            if expiry < today:
                errors.append(f"{check_id}: waiver expired on {expires}")
            elif (expiry - today).days > MAX_WAIVER_DAYS:
                errors.append(f"{check_id}: waiver expires more than {MAX_WAIVER_DAYS} days out")
            continue
        # 'pass' requires an approval (where needed) and hashed, unchanged local evidence.
        if check_id in HUMAN_APPROVAL_CHECKS:
            approval = item.get("approval")
            approver = approval.get("approved_by", "") if isinstance(approval, dict) else ""
            if not approver or is_ai_identity(approver) or approver not in approvers:
                errors.append(f"{check_id}: pass requires approval.approved_by listed in {APPROVERS_FILE}")
                continue
        evidence = item.get("evidence")
        if not isinstance(evidence, list) or not evidence:
            errors.append(f"{check_id}: pass requires a linked evidence file")
            continue
        has_run = False
        for e in evidence:
            if not isinstance(e, dict) or not isinstance(e.get("note"), str) or not e["note"].strip():
                errors.append(f"{check_id}: each evidence entry needs a meaningful note")
                continue
            location = proof_path(e.get("path"), project)
            if location is None:
                errors.append(f"{check_id}: evidence path missing/empty/outside project: {e.get('path')!r}")
                continue
            if e.get("sha256") != sha256_file(location):
                errors.append(f"{check_id}: evidence missing sha256 or changed since recording: {e.get('path')!r}")
                continue
            run = e.get("run")
            if isinstance(run, dict) and run.get("exit_code") == 0:
                has_run = True
        if check_id in RUN_REQUIRED_CHECKS and not has_run:
            errors.append(f"{check_id}: requires a captured command run with exit_code 0 (rpi.py run)")
    return errors, counters


def run_captured(record_path: Path, check_id: str, command: list[str], timeout: int = 1800) -> int:
    """Run a command without a shell, capture its output to proof/, and link it to a check."""
    if not command:
        raise ValueError("No command given after --")
    project = project_for_record(record_path)
    data = load_json(record_path)
    if check_id not in data.get("checks", {}):
        raise ValueError(f"Unknown check: {check_id}")
    proof_dir = record_path.parent / "proof"
    proof_dir.mkdir(exist_ok=True)
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    try:
        proc = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
        returncode, output = proc.returncode, proc.stdout + proc.stderr
    except FileNotFoundError as exc:
        raise ValueError(f"Command not found: {command[0]}") from exc
    except subprocess.TimeoutExpired:
        returncode, output = 124, f"TIMEOUT after {timeout}s\n"
    command_text = shlex.join(command)
    log = proof_dir / f"{check_id}-{stamp}.log"
    log.write_text(f"$ {command_text}\nexit_code={returncode}\n--- output ---\n{output}",
                   encoding="utf-8")
    entry = {
        "path": log.relative_to(project).as_posix(),
        "note": f"Captured run of `{command_text}`, exit_code={returncode}",
        "sha256": sha256_file(log),
        "run": {"command": command_text, "exit_code": returncode},
    }
    check = data["checks"][check_id]
    if not isinstance(check.get("evidence"), list):
        check["evidence"] = []
    check["evidence"].append(entry)
    record_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return returncode


def cmd_changes(project: Path, base: str) -> int:
    project = project.expanduser().resolve()
    paths = changed_paths_from_git(project, base)
    flags = sorted(risk_flags_for_paths(paths))
    if not flags:
        print("No risk-area paths changed; no RPI record required.")
        return 0
    print(f"Risk areas touched: {', '.join(flags)}")
    records = [project / p for p in paths if re.fullmatch(r"docs/rpi/[^/]+/evidence\.json", p)]
    if not records:
        print("NOT READY: risk-area changes require an RPI record (docs/rpi/<task>/evidence.json) "
              "in this change.")
        return 1
    failed = False
    for record in records:
        errors, _ = evaluate(record, "implement", paths)
        print(f"{record.relative_to(project).as_posix()}: {'NOT READY' if errors else 'READY'}")
        for msg in errors:
            print(f"  - {msg}")
        failed = failed or bool(errors)
    return int(failed)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="RPI scoped record + evidence gate checking (not certification)")
    commands = parser.add_subparsers(dest="command", required=True)
    init = commands.add_parser("init", help="Create RPI docs/evidence records without overwriting")
    init.add_argument("--project", default=".", help="Project directory")
    init.add_argument("--task", required=True, help="Short task title")
    init.add_argument("--tier", choices=spec()["tiers"], default="standard")
    for command in ("status", "validate"):
        sub = commands.add_parser(command, help=f"{command.capitalize()} evidence gate state")
        sub.add_argument("--record", required=True, type=Path)
        sub.add_argument("--phase", choices=spec()["phases"], default="release",
                         help="Last gate to enforce; defaults to release (strictest)")
        sub.add_argument("--changed-from", metavar="BASE",
                         help="Compare HEAD with BASE (git) and enforce changed-path risk escalation")
    run = commands.add_parser("run", help="Run a command, capture output, and link it to a check")
    run.add_argument("--record", required=True, type=Path)
    run.add_argument("--check", required=True, help="Check ID, e.g. I-02")
    run.add_argument("command_argv", nargs=argparse.REMAINDER, help="Command after --")
    changes = commands.add_parser("changes", help="Require a record when changed paths touch risk areas")
    changes.add_argument("--project", default=".", type=Path)
    changes.add_argument("--changed-from", required=True, metavar="BASE")
    args = parser.parse_args(argv)
    try:
        if args.command == "init":
            location = initialize(Path(args.project), args.task, args.tier)
            print(f"Created {location}\nAll checks start PENDING; fill genuine evidence before validation.\n"
                  f"Approvers allowlist lives at {APPROVERS_FILE} (CODEOWNERS-protected).")
            return 0
        if args.command == "run":
            command = args.command_argv[1:] if args.command_argv[:1] == ["--"] else args.command_argv
            returncode = run_captured(args.record, args.check, command)
            print(f"Captured exit_code={returncode} linked to {args.check} (check status unchanged)")
            return returncode
        if args.command == "changes":
            return cmd_changes(args.project, args.changed_from)
        changed = None
        if args.changed_from:
            changed = changed_paths_from_git(project_for_record(args.record), args.changed_from)
        errors, counters = evaluate(args.record, args.phase, changed)
        state = "READY" if not errors else "NOT READY"
        print(f"RPI {args.phase.upper()} GATE: {state}")
        print(" ".join(f"{key}={count}" for key, count in counters.items()))
        if errors:
            print("Open gate issues:")
            for msg in errors:
                print(f"  - {msg}")
        print("Note: READY validates hashes, approvals against the allowlist, and declared "
              "status. It does not prove evidence truth or software quality.")
        return int(bool(errors))
    except (ValueError, OSError) as exc:
        print(f"RPI ERROR: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())

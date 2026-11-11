#!/usr/bin/env python3
"""
Generate assert-in-postgres.sql from fixtures.json.

The fixture values (inputs, expected canonical strings, expected hashes)
are the single source of truth; this script only re-renders them as SQL
literals with correct escaping, so the SQL assertions can never drift
from the JSON fixtures by transcription error.

    python3 tests/hash-parity/generate_sql_assertions.py
"""

import json
from pathlib import Path

HERE = Path(__file__).parent


def sql_literal(text: str) -> str:
    return "'" + text.replace("'", "''") + "'"


def jsonb_literal(obj: dict) -> str:
    rendered = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return sql_literal(rendered) + "::jsonb"


def main() -> None:
    fixtures = json.loads((HERE / "fixtures.json").read_text(encoding="utf-8"))

    lines: list[str] = []
    lines.append("-- ============================================================================")
    lines.append("-- Hash-parity assertions for Postgres — Nexvar Studio")
    lines.append("-- GENERATED from fixtures.json by generate_sql_assertions.py; do not")
    lines.append("-- edit expected values by hand — regenerate instead.")
    lines.append("--")
    lines.append("-- STATUS: this script CANNOT RUN in the build environment (no live DB).")
    lines.append("-- Run it AFTER migrations 0001 + 0002 are applied (0002 implements")
    lines.append("-- docs/HASH-CANONICAL-FORM.md: public.canonical_package_string(jsonb)")
    lines.append("-- and the fixed public.content_hash). Any failed assertion raises an")
    lines.append("-- exception and psql exits non-zero (ON_ERROR_STOP is set below).")
    lines.append("--")
    lines.append("-- Run with:")
    lines.append('--   psql "$DATABASE_URL" -f tests/hash-parity/assert-in-postgres.sql')
    lines.append("-- or paste into the Supabase SQL editor.")
    lines.append("-- ============================================================================")
    lines.append("")
    lines.append("\\set ON_ERROR_STOP on")
    lines.append("set client_encoding = 'UTF8';")
    lines.append("")

    lines.append("-- ---------------------------------------------------------------------------")
    lines.append("-- 1. Script stage: content_hash('script', job) == fixture SHA-256.")
    lines.append("--    (A jobs composite is built in memory — no rows are inserted.)")
    lines.append("-- ---------------------------------------------------------------------------")
    for s in fixtures["scripts"]:
        lines.append(f"-- script fixture: {s['name']}")
        lines.append("do $$")
        lines.append("declare v_job public.jobs;")
        lines.append("begin")
        lines.append(f"  v_job.script_text := {sql_literal(s['input'])};")
        lines.append(
            "  if public.content_hash('script'::public.approval_stage, v_job)"
            f" <> {sql_literal(s['expectedSha256'])} then"
        )
        lines.append(
            f"    raise exception 'script hash mismatch: {s['name']}';"
        )
        lines.append("  end if;")
        lines.append("end $$;")
        lines.append("")

    lines.append("-- ---------------------------------------------------------------------------")
    lines.append("-- 2. Package stage: canonical string and content_hash agree with fixtures.")
    lines.append("-- ---------------------------------------------------------------------------")
    for p in fixtures["packages"]:
        lines.append(f"-- package fixture: {p['name']}")
        lines.append("do $$")
        lines.append("declare v_job public.jobs;")
        lines.append("begin")
        lines.append(
            "  if public.canonical_package_string("
            f"{jsonb_literal(p['input'])})"
            f" <> {sql_literal(p['expectedCanonical'])} then"
        )
        lines.append(
            f"    raise exception 'canonical string mismatch: {p['name']}';"
        )
        lines.append("  end if;")
        lines.append(f"  v_job.package := {jsonb_literal(p['input'])};")
        lines.append(
            "  if public.content_hash('package'::public.approval_stage, v_job)"
            f" <> {sql_literal(p['expectedSha256'])} then"
        )
        lines.append(
            f"    raise exception 'package hash mismatch: {p['name']}';"
        )
        lines.append("  end if;")
        lines.append("end $$;")
        lines.append("")

    script = fixtures["scripts"][2]  # unicode script
    package = fixtures["packages"][0]  # ep7-like package
    lines.append("-- ---------------------------------------------------------------------------")
    lines.append("-- 3. End-to-end: approval_is_current() is true while content is unchanged")
    lines.append("--    and false after an edit. Runs in a transaction and ROLLS BACK —")
    lines.append("--    no test rows survive.")
    lines.append("-- ---------------------------------------------------------------------------")
    lines.append("begin;")
    lines.append("do $$")
    lines.append("declare")
    lines.append("  v_profile uuid := gen_random_uuid();")
    lines.append("  v_channel uuid := gen_random_uuid();")
    lines.append("  v_job     uuid := gen_random_uuid();")
    lines.append("begin")
    lines.append(
        "  insert into public.profiles (id, email, display_name)"
        " values (v_profile, 'hash-parity@example.invalid', 'Hash Parity Test');"
    )
    lines.append(
        "  insert into public.channels (id, slug, name, owner_id)"
        " values (v_channel, 'hash-parity-test', 'Hash Parity Test', v_profile);"
    )
    lines.append(
        "  insert into public.jobs (id, channel_id, kind, title, status,"
        " script_text, script_summary, package) values (v_job, v_channel,"
        " 'lesson', 'Hash parity', 'package_review',"
        f" {sql_literal(script['input'])}, '', {jsonb_literal(package['input'])});"
    )
    lines.append(
        "  insert into public.approvals (job_id, stage, content_hash, decision, decided_by)"
        f" values (v_job, 'script', {sql_literal(script['expectedSha256'])}, 'approved', v_profile);"
    )
    lines.append(
        "  insert into public.approvals (job_id, stage, content_hash, decision, decided_by)"
        f" values (v_job, 'package', {sql_literal(package['expectedSha256'])}, 'approved', v_profile);"
    )
    lines.append(
        "  if not public.approval_is_current(v_job, 'script'::public.approval_stage) then"
    )
    lines.append("    raise exception 'approval_is_current(script) should be true';")
    lines.append("  end if;")
    lines.append(
        "  if not public.approval_is_current(v_job, 'package'::public.approval_stage) then"
    )
    lines.append("    raise exception 'approval_is_current(package) should be true';")
    lines.append("  end if;")
    lines.append("  update public.jobs set script_text = script_text || ' edited' where id = v_job;")
    lines.append(
        "  if public.approval_is_current(v_job, 'script'::public.approval_stage) then"
    )
    lines.append("    raise exception 'approval_is_current(script) should be false after edit';")
    lines.append("  end if;")
    lines.append("end $$;")
    lines.append("rollback;")
    lines.append("")
    lines.append("select 'HASH PARITY (Postgres): ALL PASS' as result;")
    lines.append("")

    out = HERE / "assert-in-postgres.sql"
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"wrote {out}")


if __name__ == "__main__":
    main()

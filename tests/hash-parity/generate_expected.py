#!/usr/bin/env python3
"""
Independent expected-value generator for the hash-parity fixtures.

This script is the CROSS-IMPLEMENTATION reference: it shares no code with
lib/hash.ts. Canonical package JSON is produced with Python's json module
(sort_keys=True, separators=(",", ":"), ensure_ascii=False) over exactly
the 7 PackageInfo fields, and hashes with hashlib.sha256 over UTF-8 bytes.

Run it to (re)generate fixtures.json:

    python3 tests/hash-parity/generate_expected.py

If lib/hash.ts and this script ever disagree on a fixture, at least one
side violates docs/HASH-CANONICAL-FORM.md — that disagreement is the
parity bug the test suite exists to catch.
"""

import hashlib
import json
from pathlib import Path

PACKAGE_FIELDS = [
    "title",
    "description",
    "captionsStatus",
    "durationLabel",
    "creditCost",
    "creditBreakdown",
    "coverCard",
]


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def canonical_package_string(pkg: dict) -> str:
    subset = {field: pkg[field] for field in PACKAGE_FIELDS}
    return json.dumps(
        subset,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )


SCRIPTS = [
    {
        "name": "empty-string",
        "input": "",
    },
    {
        "name": "plain-ascii-multiline",
        "input": (
            "S1 - HOOK\n"
            '"Post it once, and the mirror entry writes itself."\n'
            "S2 - DEMO\n"
            "A $5,000 transfer from Holdings to Renovations."
        ),
    },
    {
        "name": "unicode-em-dash-middle-dot-accents-emoji",
        "input": (
            "S1 · HOOK — «Post once, reconcile to zéro»\n"
            "Café · naïve · résumé · Über — coûts: 5 000 $ · "
            "LedgerPro™ … fin 🎬"
        ),
    },
]

PACKAGES = [
    {
        "name": "ep7-like-credit-55-unicode-breakdown",
        "input": {
            "title": "How to Record an Intercompany Transfer in LedgerPro (Both Companies, One Entry)",
            "description": (
                "Two related companies? Stop typing every intercompany entry twice. "
                "Post a $5,000 transfer between Prairie Peak Holdings and Prairie Peak "
                "Renovations, watch LedgerPro write the mirror entry automatically, "
                "void the pair the correct way, and prove the two companies reconcile "
                "to $0.00. (Full posting pack: POSTING-PACK.md in the episode folder.)"
            ),
            "captionsStatus": "ready",
            "durationLabel": "5:22",
            "creditCost": 55,
            "creditBreakdown": "Avatar hook 27 · Avatar close 25 · Voice narration (S2–S9) 3",
            "coverCard": "cover-card.png — his photo + hook, kit template (first frame)",
        },
    },
    {
        "name": "zero-credit-empty-string-fields",
        "input": {
            "title": "Draft Short — Untitled",
            "description": "",
            "captionsStatus": "missing",
            "durationLabel": "0:00",
            "creditCost": 0,
            "creditBreakdown": "",
            "coverCard": "",
        },
    },
    {
        "name": "unicode-heavy-with-extra-db-keys-ignored",
        "input": {
            "title": "Café · Guide — L'impôt simplifié 🎬",
            "description": "Résumé — “déjà vu” · 100% vérifié · coût: 0 $ …",
            "captionsStatus": "ready",
            "durationLabel": "1:05",
            "creditCost": 13,
            "creditBreakdown": "Hook 7 · Close 6 — café",
            "coverCard": "cover — café.png",
            # Extra keys a job's package JSONB may carry in the DB (posting
            # metadata). They are OUTSIDE the hashed payload by design and
            # both canonicalizers must ignore them.
            "postedUrl": "https://example.invalid/posted/123",
            "internalNote": "not part of the approval payload",
        },
    },
]


def main() -> None:
    fixtures = {
        "version": 1,
        "description": (
            "Hash-parity fixtures for Nexvar Studio. Expected values were "
            "computed INDEPENDENTLY of lib/hash.ts by "
            "tests/hash-parity/generate_expected.py (Python hashlib + "
            "json.dumps canonicalizer). Canonical form: "
            "docs/HASH-CANONICAL-FORM.md."
        ),
        "scripts": [
            {**s, "expectedSha256": sha256_hex(s["input"])} for s in SCRIPTS
        ],
        "packages": [
            {
                **p,
                "expectedCanonical": canonical_package_string(p["input"]),
                "expectedSha256": sha256_hex(canonical_package_string(p["input"])),
            }
            for p in PACKAGES
        ],
    }
    out = Path(__file__).with_name("fixtures.json")
    out.write_text(
        json.dumps(fixtures, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"wrote {out} ({len(SCRIPTS)} scripts, {len(PACKAGES)} packages)")


if __name__ == "__main__":
    main()

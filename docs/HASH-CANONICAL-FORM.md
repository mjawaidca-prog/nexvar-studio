# Hash Canonical Form — Nexvar Studio approvals

**Status:** normative spec. Implemented app-side in `lib/hash.ts`;
migration **0002 must implement §5 exactly** so Postgres
`approval_is_current()` agrees with the app. Verified by
`tests/hash-parity/` (see §6).

## 1. Why this exists

Approvals are hash-bound: an approval is valid only while its stored hash
equals the hash of the current content. That only works if the app and
Postgres hash **byte-identical input strings**.

Migration 0001 got the script stage right but the package stage wrong: it
hashed `package::text` — Postgres jsonb's own text rendering, which orders
keys by length-then-bytes and uses `": "` / `", "` separators. No JavaScript
JSON serializer produces that string, so app and SQL could never agree on a
package hash. This spec replaces that rendering with one canonical form
both sides can compute.

## 2. The hash (both stages)

- Digest: SHA-256 over the **UTF-8 bytes** of the hash input string.
- Output: lowercase hex, 64 characters. No prefix (the old scaffold
  `fnv1a:` values are void under this scheme).
- No Unicode normalization, no trimming, no case folding — ever. The input
  is hashed exactly as stored / as passed.

## 3. Stage: `script`

- Hash input = the script text **verbatim** (`jobs.script_text` /
  `Job.scriptText`), including any trailing newline.
- `contentHashForScript(t) = sha256Hex(t)`.
- This is identical to the 0001 SQL script stage
  (`sha256(convert_to(script_text, 'UTF8'))`), so existing script-stage
  semantics do not change. The empty string hashes to
  `e3b0c442…b7852b855` (the well-known SHA-256 of nothing).

## 4. Stage: `package`

- Hash input = `canonicalPackageString(pkg)`, defined here.
- The hashed payload is **exactly these 7 fields** of `PackageInfo`
  (`lib/types.ts`) — no more, no fewer:

  | field | JSON type | note |
  |---|---|---|
  | `captionsStatus` | string | `"ready"` \| `"missing"` |
  | `coverCard` | string | |
  | `creditBreakdown` | string | |
  | `creditCost` | number | **integer only** (measured whole credits), see §4.2 |
  | `description` | string | |
  | `durationLabel` | string | |
  | `title` | string | |

- The table above is already in canonical order: keys sorted ascending
  **bytewise** (all keys are ASCII, so this is ordinary lexicographic
  order).

### 4.1 Canonical string construction

1. One JSON object containing exactly the 7 fields, keys in the order
   above. Input key order is irrelevant.
2. Separators are `,` and `:` — **no spaces anywhere**.
3. Each string value is JSON-escaped exactly as JavaScript
   `JSON.stringify(value)` escapes it (RFC 8259 string encoding;
   non-ASCII characters are emitted raw, **not** `\uXXXX`-escaped).
4. `creditCost` is rendered as a JSON number (§4.2).
5. Nothing else is added: no wrapper, no stage label, no trailing newline.

Example (from the fixtures):

```
{"captionsStatus":"missing","coverCard":"","creditBreakdown":"","creditCost":0,"description":"","durationLabel":"0:00","title":"Draft Short — Untitled"}
```

### 4.2 The `creditCost` number rule

- Domain rule: `creditCost` is a whole number of credits (the credit
  ledger is integer-only too). Both sides render an integer with no
  decimal point, no exponent, no leading zeros or `+`: `0`, `55`.
  (JavaScript: `JSON.stringify(55) === "55"`.)
- The SQL function must **normalize integral JSON numbers** before
  rendering: a jsonb value stored as `55.0` renders as `55`, matching the
  app, where `55.0 === 55`. §5 does this via `trunc(...)::bigint`.
- A non-integral `creditCost` is a data error: the SQL function raises,
  and the app must never produce one. Silently rendering it would risk
  divergence (Postgres `numeric` text vs JS shortest-round-trip decimal).

### 4.3 Extra keys are OUTSIDE the hashed payload — by design

A job's package JSONB in the DB may carry keys beyond the 7 above —
posting metadata such as `postedUrl`, internal notes, platform IDs.
**Both sides must ignore them.** Rationale: the approval (Tap 2) covers
the 7 review fields Muhammad actually sees and approves; metadata written
*after* approval (e.g. the URL once the video is posted) must not retro-
actively void that approval. Changing any of the 7 fields must — and
does — change the hash.

### 4.4 Missing / null package

- All 7 fields are required, with the types in §4. If a field is missing
  or has the wrong JSON type, the SQL function **raises an exception**
  rather than guessing a rendering the app would not reproduce. The app
  side is typed (`PackageInfo`), so a well-formed app object always has
  all 7.
- Whole-package special case (parity with 0001): if `jobs.package IS
  NULL`, the package-stage hash input is the **empty string**. A package
  approval must never be recorded against a null package anyway; this
  rule only keeps `content_hash()` total.

## 5. SQL-side algorithm — what migration 0002 must implement

Migration 0002 must:

1. Create `public.canonical_package_string(jsonb) → text` implementing §4.
2. Replace `public.content_hash(public.approval_stage, public.jobs)`
   (same signature, so `approval_is_current()` keeps working unchanged)
   so its package branch uses `canonical_package_string` instead of
   `package::text`.
3. Leave the script branch byte-identical to 0001.

String escaping parity: for each string field, the sketch below re-encodes
the *extracted text value* with `to_jsonb(text)::text`, which produces an
RFC 8259 JSON string literal (quotes/backslash/control characters escaped,
non-ASCII emitted raw as UTF-8) — the same output as `JSON.stringify` for
any string Postgres `text` can hold. **Do not** build the canonical string
from jsonb fragments (`(pkg -> 'title')::text` renders jsonb's own format)
and **do not** use `pkg::text` anywhere in it.

```sql
-- Helper: one field as a canonical JSON string literal, or raise.
create or replace function public.canonical_json_string(
  p_package jsonb, p_key text
) returns text language plpgsql immutable as $$
begin
  if jsonb_typeof(p_package -> p_key) is distinct from 'string' then
    raise exception
      'canonical_package_string: field % must be a JSON string', p_key;
  end if;
  return to_jsonb(p_package ->> p_key)::text;
end $$;

create or replace function public.canonical_package_string(
  p_package jsonb
) returns text language plpgsql immutable as $$
declare
  v_credit numeric;
begin
  if p_package is null or jsonb_typeof(p_package) <> 'object' then
    raise exception 'canonical_package_string: package must be a jsonb object';
  end if;
  if jsonb_typeof(p_package -> 'creditCost') is distinct from 'number' then
    raise exception 'canonical_package_string: creditCost must be a JSON number';
  end if;
  v_credit := (p_package ->> 'creditCost')::numeric;
  if v_credit <> trunc(v_credit) then
    raise exception 'canonical_package_string: creditCost must be an integer';
  end if;

  return '{'
    || '"captionsStatus":'  || public.canonical_json_string(p_package, 'captionsStatus')
    || ',"coverCard":'      || public.canonical_json_string(p_package, 'coverCard')
    || ',"creditBreakdown":' || public.canonical_json_string(p_package, 'creditBreakdown')
    || ',"creditCost":'     || trunc(v_credit)::bigint::text
    || ',"description":'    || public.canonical_json_string(p_package, 'description')
    || ',"durationLabel":'  || public.canonical_json_string(p_package, 'durationLabel')
    || ',"title":'          || public.canonical_json_string(p_package, 'title')
    || '}';
end $$;

-- content_hash: same signature as 0001; script branch unchanged.
create or replace function public.content_hash(
  p_stage public.approval_stage, p_job public.jobs
) returns text language plpgsql immutable as $$
begin
  return encode(sha256(convert_to(
    case p_stage
      when 'script' then p_job.script_text
      when 'package' then
        case when p_job.package is null then ''
             else public.canonical_package_string(p_job.package)
        end
    end, 'UTF8')), 'hex');
end $$;
```

(`sha256(bytea)` and `convert_to(text, 'UTF8')` are used exactly as in
0001; `pgcrypto` is already enabled there.)

## 6. Verification

- **Fixtures** — `tests/hash-parity/fixtures.json`: 3 script samples
  (empty, plain ASCII, unicode incl. `—`, `·`, accents, emoji) and 3
  package objects (unicode, empty-string fields, `creditCost` 0 and 55,
  one carrying extra DB keys). Expected canonical strings and hashes were
  computed **independently** of `lib/hash.ts` by
  `tests/hash-parity/generate_expected.py` (Python `hashlib` +
  `json.dumps(sort_keys=True, separators=(",", ":"), ensure_ascii=False)`
  over the 7 fields), and spot-checked with `sha256sum`.
- **App test** (runs green now):

  ```
  node tests/hash-parity/run.test.mjs
  ```

  Plain node; executes the real `lib/hash.ts` via Node's built-in type
  stripping (default-on in Node ≥ 23.6 / 24; on Node 22 add
  `--experimental-strip-types`). 24 checks: fixture hashes, canonical
  strings, key-order independence, extra-keys-ignored. A
  `MODULE_TYPELESS_PACKAGE_JSON` warning on stderr is benign — do **not**
  "fix" it by adding `"type": "module"` to `package.json` (Next.js
  config loading depends on the current setting).
- **Postgres test** — `tests/hash-parity/assert-in-postgres.sql`
  (generated from the fixtures by `generate_sql_assertions.py`):
  asserts `canonical_package_string` and `content_hash` against every
  fixture, plus an end-to-end `approval_is_current()` true→false check
  in a rolled-back transaction. **It cannot run in the build environment
  (no live DB)** — run it after migrations 0001 + 0002 are applied:

  ```
  psql "$DATABASE_URL" -f tests/hash-parity/assert-in-postgres.sql
  ```

  Migration 0002 is not done until this script passes.

## 7. App API (lib/hash.ts)

| export | definition |
|---|---|
| `sha256Hex(input)` | lowercase hex SHA-256 of UTF-8 bytes (`node:crypto`) |
| `canonicalPackageString(pkg)` | §4 canonical string |
| `contentHashForScript(scriptText)` | `sha256Hex(scriptText)` |
| `contentHashForPackage(pkg)` | `sha256Hex(canonicalPackageString(pkg))` |
| `contentHash(input)` | legacy alias of `sha256Hex`, kept so existing call sites compile until rewired to the stage-aware functions |

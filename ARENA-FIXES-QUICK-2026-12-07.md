# Arena review — quick fixes (2 of 6), built and verified Dec 7, 2026

Arena AI reviewed the Studio repo at commit `9834c21` (main head, PR #2
merged). The Desk verified all six findings true against the code the same
day. This note covers the two quick fixes, implemented in the local tree
only — **nothing pushed, nothing deployed**. Shipping them is Muhammad's
go; the remaining four findings need a bigger job (see below).

## Fix 1 — Open redirect in `safeNext` (Arena finding 2)

**Bug:** both copies of `safeNext` (`app/auth/callback/route.ts` and
`app/signin/page.tsx`) only rejected targets starting with `//`, so
`/\evil.com` passed — and `new URL("/\\evil.com", base)` resolves to
`https://evil.com/`.

**Change:** one shared guard, `lib/safe-next.ts`. It parses the target
against the trusted base and requires the result to stay on that origin;
anything else (protocol-relative hosts, backslash tricks, absolute
external URLs, `javascript:`) falls back to `/inbox`. Both call sites
now use it; the duplicated local functions are gone.

**Tests:** `tests/safe-next/run.test.mjs` — 21 checks, all pass
(`node tests/safe-next/run.test.mjs`). It also pins down the edge cases
the first draft got wrong: a lone leading backslash (`\evil.com`) and
encoded slashes inside a path segment are same-origin paths, not
escapes, so they are allowed as harmless paths.

## Fix 2 — Fail closed when Supabase config is missing (Arena finding 3)

**Bug:** with `STUDIO_DATA_BACKEND=supabase` but the keys missing,
`getSupabaseBackend()` logged one warning and returned null, so every
data read silently fell back to the in-memory mock store — a bad deploy
would show demo data and let taps "succeed" without persisting.

**Change:** `lib/supabase-data.ts` — when the supabase backend is
explicitly requested but unconfigured, `getSupabaseBackend()` now throws
a hard error naming the missing keys and the fix. Mock mode is unchanged
and stays available by leaving `STUDIO_DATA_BACKEND` unset (local dev).
Doc comments in `lib/data.ts` and `middleware.ts` updated to match.

**Deliberately NOT done in middleware:** the first attempt added a
middleware redirect for the misconfigured state, but verification showed
the check never fires — `process.env.STUDIO_DATA_BACKEND` is compiled
away in the Next 16 Turbopack Edge bundle (no literal survives in
`.next/server/edge/chunks/`). The branch was removed rather than left as
look-like protection. The data layer is the guarantee; it runs in the
Node runtime where `process.env` is reliable.

## Verification (all run Dec 7, 2026, local tree)

- `node tests/safe-next/run.test.mjs` — 21/21 pass.
- `npx tsc --noEmit` — clean. `npm run build` — clean.
- Runtime, production server, three states:
  - **Misconfigured** (`STUDIO_DATA_BACKEND=supabase`, no keys): `/inbox`
    returns **500** with "Studio is not configured…" in the server log;
    zero mock job titles served. Fail-closed proven.
  - **Mock mode** (backend unset, no keys): `/inbox` returns **200**
    with the mock seed jobs listed. Local dev preserved.
  - **Normal mode** (keys + backend, no session): `/inbox` **307** to
    `/signin?next=%2Finbox`, `/signin` 200. Unchanged.

## Files changed

- NEW `lib/safe-next.ts`, NEW `tests/safe-next/run.test.mjs`
- EDIT `app/auth/callback/route.ts`, `app/signin/page.tsx`,
  `lib/supabase-data.ts`, `lib/data.ts` (comment), `middleware.ts`
  (comment only — behaviour unchanged)

## Still open (Arena findings 1, 4, 5, 6)

- **Server-side approval gates + atomic decisions** — the substantive
  one: validate job state, linked facts, captions and prior approval in
  a transactional database function (or RPC), not a disabled button.
  Needs a plan and a migration; do not improvise it.
- **Test/lint scripts + CI** — suites exist under `tests/`, but
  `package.json` has only build/dev/start and there is no GitHub
  Actions workflow. (This fix adds the first runnable test; wiring a
  `test` script + CI belongs with this item.)
- **Version pinning** — `next`, `react`, `react-dom` are `latest`; no
  Node version declared. Pin + declare, then use it in CI.
- **Middleware env lesson (carries into the gates work):** anything the
  fix needs from a non-public env var must live in Node-runtime code
  (route handlers / server actions / RPC), never in middleware.

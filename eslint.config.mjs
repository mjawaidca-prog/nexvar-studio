// ESLint flat config (Arena housekeeping, Dec 7, 2026).
// Next.js core-web-vitals + TypeScript rule sets; test runners and build
// output are out of scope (the suites are plain-node scripts with their
// own conventions, verified by `npm test`).
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  {
    // cleanup-* holds dated one-off operator scripts (plain CommonJS,
    // run once by hand) — not shipped app code, out of lint scope.
    ignores: [".next/**", "node_modules/**", "tests/**", "scripts/**", "supabase/**", "cleanup-*/**", "next-env.d.ts"],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    // The sign-in and set-password pages read URL parameters once on
    // mount (post-redirect state) and set state from the effect — the
    // standard pattern for this, deliberately kept rather than refactored
    // inside an auth flow. Documented exception, these two files only.
    files: ["app/signin/page.tsx", "app/set-password/page.tsx"],
    rules: {
      "react-hooks/set-state-in-effect": "off",
    },
  },
];

export default config;

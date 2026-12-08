/**
 * StudioShell navigation hrefs, mapped onto the app's routes.
 * Redesign (Dec 7, 2026): the shell carries the full workspace —
 * Overview (/), Production Inbox, Research Desk, Pipeline, Agents and the
 * Prompt Library — plus the studio resources (Assets, Credit Ledger).
 * "facts" is null ON PURPOSE: there is no Fact Registry browsing route,
 * so the shell renders it as a non-interactive "Planned" item instead of
 * linking to an imaginary page (combined brief §11A). Job fact links live
 * on the job pages and are unaffected.
 */
export const STUDIO_NAV = {
  overview: "/",
  inbox: "/inbox",
  research: "/research",
  pipeline: "/pipeline",
  agents: "/agents",
  prompts: "/prompts",
  facts: null,
  assets: "/assets",
  credits: "/ledger",
} as const;

export type StudioSection = keyof typeof STUDIO_NAV;

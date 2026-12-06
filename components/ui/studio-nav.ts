/**
 * StudioShell navigation hrefs, mapped onto the app's routes.
 * /pipeline and /assets arrived with Brief #2's screens. "settings"
 * remains a PLACEHOLDER: the app has no settings route yet, so it points
 * at sign-in until the command-centre IA lands.
 */
export const STUDIO_NAV = {
  inbox: "/inbox",
  pipeline: "/pipeline",
  assets: "/assets",
  credits: "/ledger",
  settings: "/signin",
} as const;

/**
 * Production styles — the visual layout a job is produced in.
 *
 * Two styles exist (mirrors the jobs.production_style CHECK constraint in
 * supabase/migrations/0012_production_style.sql — extend both together):
 *
 *  - lively_presenter: the presenter stays on screen for the whole video
 *    with an animated panel beside him that BUILDS in sync with the
 *    narration (step diagrams, count-up numbers, key-phrase signals,
 *    checklists, screen insets). Presenter size modulates: LARGE at the
 *    hook, verdicts and the close; small INSET while the panel carries
 *    detail (Beege et al. 2023 — a large presenter image measurably
 *    competes with the visuals it sits beside). Muhammad's decision,
 *    2026-12-08: this is the house style for EVERY video on every channel.
 *    Full spec: video-production/studio-kit/STYLE-LIVELY-PRESENTER.md;
 *    templates: studio-kit/hyperframes/templates/lively-*.
 *  - screen_led: the pre-Dec-2026 house style — full-screen footage with
 *    the presenter bookending (avatar hook + close). Kept as a per-job
 *    exception for pure screen walkthroughs where a presenter inset would
 *    cover the UI being taught.
 *
 * Like the presenter scene (lib/scenes), the style is production metadata:
 * it is NOT an input to the script hash (script text verbatim) or the
 * package hash (the 7 PackageInfo fields — see lib/hash.ts), so changing
 * it never voids Tap 1 or Tap 2. Muhammad picks it on the Script Review
 * screen, beside the approval panel, BEFORE production spends anything.
 */

export type ProductionStyle = "lively_presenter" | "screen_led";

export interface ProductionStyleInfo {
  id: ProductionStyle;
  /** Short label for chips and lists. */
  name: string;
  /** One line for pickers: what the viewer sees. */
  blurb: string;
  /** Picker card copy — what Muhammad reads when choosing. */
  pickerLabel: string;
  pickerDetail: string;
}

export const PRODUCTION_STYLES: ProductionStyleInfo[] = [
  {
    id: "lively_presenter",
    name: "Lively presenter",
    blurb: "Presenter on screen throughout, animated panel beside him",
    pickerLabel: "Lively presenter",
    pickerDetail: "You stay on screen, animated panel beside you",
  },
  {
    id: "screen_led",
    name: "Screen-led",
    blurb: "Full-screen footage, presenter bookends it",
    pickerLabel: "Screen-led",
    pickerDetail: "Full-screen footage, you bookend it",
  },
];

/** The house default — every new job starts here (Muhammad, 2026-12-08). */
export const DEFAULT_PRODUCTION_STYLE: ProductionStyle = "lively_presenter";

export function isProductionStyle(value: unknown): value is ProductionStyle {
  return value === "lively_presenter" || value === "screen_led";
}

/**
 * Coerce a stored value (DB column, legacy row, mock seed) to a style.
 * Unset/invalid reads as the house default — the same rule the migration's
 * column DEFAULT applies to new rows.
 */
export function toProductionStyle(value: unknown): ProductionStyle {
  return isProductionStyle(value) ? value : DEFAULT_PRODUCTION_STYLE;
}

export function productionStyleInfo(style: ProductionStyle): ProductionStyleInfo {
  return PRODUCTION_STYLES.find((s) => s.id === style) ?? PRODUCTION_STYLES[0];
}

import type { JobKind } from "../types";

/**
 * Presenter scene / setting library — the CloneIQ-style setting picker.
 *
 * Muhammad asked (2026-11-24) for the avatar to be placeable in a setting —
 * at a computer desk, in a classroom with a board, before an audience —
 * the way CloneIQ offers scene selection. This module is the single source
 * of truth for the v1 library; the job page picker, the package summary and
 * the production docs (studio-kit/SCENES.md) all read from here.
 *
 * HONEST METHOD (house production reality — see SCENES.md):
 * - "plate-composite": the avatar segment is composited as a presenter
 *   frame over a scene plate (a 1920×1080 background image) during
 *   assembly, in the same ffmpeg pipeline already used for screens and
 *   cards. Works today, no new HeyGen spend. It reads as "presenter in
 *   front of the setting", not "photographed inside the setting".
 * - "needs-look": a true in-scene look requires a dedicated HeyGen look
 *   built from source photos Muhammad supplies of himself in that setting
 *   (exact photo list in studio-kit/SCENES.md). Until those exist the
 *   setting still works via its plate.
 *
 * Every v1 entry ships a plate, so every entry is producible today via
 * plate-composite; `method` records the BEST available method per setting:
 * "plate-composite" where the plate is the intended final look, and
 * "needs-look" where the plate is an interim backdrop and the real win is
 * a future dedicated look.
 */

export type SceneId =
  | "studio-plain"
  | "desk-computer"
  | "classroom-board"
  | "stage-audience"
  | "office";

export type SceneMethod = "plate-composite" | "needs-look";

export interface Scene {
  id: SceneId;
  name: string;
  description: string;
  /** Job kinds this setting suits best (advisory — any kind may use any scene). */
  bestFor: JobKind[];
  method: SceneMethod;
  /** Plate asset, relative to ~/workspace/video-production/ (1920×1080 PNG). */
  plate: string;
}

export const DEFAULT_SCENE_ID: SceneId = "studio-plain";

export const SCENES: Scene[] = [
  {
    id: "studio-plain",
    name: "Studio — plain backdrop",
    description:
      "The current production look: Muhammad against the light studio backdrop, full frame. The default for hooks, closes and promos.",
    bestFor: ["training_episode", "promo", "app_promo", "marketing_short"],
    method: "plate-composite",
    plate: "studio-kit/scenes/studio-plain.png",
  },
  {
    id: "desk-computer",
    name: "Desk with computer",
    description:
      "Presenter seated at a desk with a computer — the natural host frame for software walkthroughs and screen-led teaching.",
    bestFor: ["training_episode", "lesson", "app_promo"],
    method: "needs-look",
    plate: "studio-kit/scenes/desk-computer.png",
  },
  {
    id: "classroom-board",
    name: "Classroom with board",
    description:
      "Presenter in front of a classroom board — the teacher frame for lessons and curriculum content.",
    bestFor: ["lesson", "quiz", "training_episode"],
    method: "needs-look",
    plate: "studio-kit/scenes/classroom-board.png",
  },
  {
    id: "stage-audience",
    name: "Stage before an audience",
    description:
      "Presenter on a stage addressing a public audience — keynote energy for announcements, promos and event pieces.",
    bestFor: ["promo", "marketing_short", "app_promo"],
    method: "needs-look",
    plate: "studio-kit/scenes/stage-audience.png",
  },
  {
    id: "office",
    name: "Professional office",
    description:
      "Presenter in a calm professional office — the advisor frame for client-facing explainers and corporate updates.",
    bestFor: ["promo", "training_episode", "marketing_short"],
    method: "plate-composite",
    plate: "studio-kit/scenes/office.png",
  },
];

const SCENE_IDS: ReadonlySet<string> = new Set(SCENES.map((s) => s.id));

export function isSceneId(value: unknown): value is SceneId {
  return typeof value === "string" && SCENE_IDS.has(value);
}

/** Resolve a stored value to a scene; anything unknown falls back to the default. */
export function getScene(id: string | null | undefined): Scene {
  return SCENES.find((s) => s.id === id) ?? SCENES[0];
}

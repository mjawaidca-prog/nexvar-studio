/**
 * Nexvar Studio — Stage 3: Brain pack loading.
 *
 * The Brain pack (brain/) is the agents' training: voice & style, the
 * standing rules, the format recipes, and — from Wave 2 — one specialist
 * pack per script specialist (brain/specialists/<agent-id>.md). Specialists
 * load the shared inheritance plus their own pack into every drafting
 * prompt (BRAIN-TRAINING.md: "no specialist works from the Brain pack
 * alone").
 *
 * Files are read from the repo tree at runtime and cached per process. A
 * missing file yields "" — drafting still works, but the run's prompt is
 * thinner; the pack files are part of the repo, so absence means a broken
 * checkout, not a normal state.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentId } from "./registry";

const STUDIO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const cache = new Map<string, string>();

export function loadBrainFile(relPath: string): string {
  const cached = cache.get(relPath);
  if (cached !== undefined) return cached;
  let text = "";
  try {
    text = readFileSync(path.join(STUDIO_ROOT, relPath), "utf8");
  } catch {
    text = "";
  }
  cache.set(relPath, text);
  return text;
}

export interface BrainPack {
  voiceAndStyle: string;
  rules: string;
  formats: string;
  /** The specialist's own pack (brain/specialists/<id>.md); "" for non-specialists. */
  specialist: string;
}

/** The pack a script specialist loads before drafting. */
export function brainPackFor(agentId: AgentId): BrainPack {
  return {
    voiceAndStyle: loadBrainFile("brain/voice-and-style.md"),
    rules: loadBrainFile("brain/rules.md"),
    formats: loadBrainFile("brain/formats.md"),
    specialist: loadBrainFile(`brain/specialists/${agentId}.md`),
  };
}

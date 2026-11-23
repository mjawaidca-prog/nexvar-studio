/**
 * Nexvar Studio — Stage 3, Wave 2: the script specialists.
 *
 * One module per specialist (lesson / shorts / promo / quiz), each loading
 * the Brain pack + its own training file (brain/specialists/<id>.md),
 * drafting ONLY from the job's linked facts (the fact gate in shared.ts),
 * and returning a draft + an agent_runs-shaped run record. Drafts become
 * Tap 1 content through lib/agents/writeback.ts — never through here.
 */

import type { Fact, Job } from "../../types";
import { scriptSpecialistFor } from "../routing";
import { draftLesson } from "./lesson";
import { draftPromo } from "./promo";
import { draftQuiz } from "./quiz";
import { draftShorts } from "./shorts";
import type { DraftOptions, SpecialistOutcome } from "./shared";

export { draftLesson } from "./lesson";
export { draftShorts } from "./shorts";
export { draftPromo } from "./promo";
export { draftQuiz, renderQuizScript, type QuizQuestion } from "./quiz";
export type { AgentRunRecord, SpecialistDraft, SpecialistOutcome, DraftOptions } from "./shared";
export { factGate, linkedFactsOnly } from "./shared";

/**
 * Draft a job with whichever script specialist owns its kind (the same
 * mapping the Brain routes on — routing.ts scriptSpecialistFor).
 */
export async function draftForJob(job: Job, facts: Fact[], options: DraftOptions = {}): Promise<SpecialistOutcome> {
  const specialist = scriptSpecialistFor(job);
  switch (specialist) {
    case "lesson":
      return draftLesson(job, facts, options);
    case "shorts":
      return draftShorts(job, facts, options);
    case "promo":
      return draftPromo(job, facts, options);
    case "quiz":
      return draftQuiz(job, facts, options);
    default:
      throw new Error(`Job kind "${job.kind}" routes to "${specialist}", which is not a script specialist.`);
  }
}

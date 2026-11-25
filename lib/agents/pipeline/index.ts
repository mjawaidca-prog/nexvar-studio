/**
 * Nexvar Studio — Stage 3, Waves 3–4: the pipeline agents.
 *
 * One module per downstream agent (clone-production / assembly / qa /
 * publishing / analytics), each producing the deterministic artefact the
 * execution plane works from — a production spec, an assembly plan, a QA
 * verdict, a posting pack, a ledger summary — behind the same gates the
 * Brain routes on (routing.ts). None of them executes the outside world:
 * no renders, no ffmpeg, no posts. Labelled plans, honest refusals.
 */

export { planProduction, parseScriptSegments, estimateAvatarCredits, estimateNarrationCredits, PRODUCTION_VOICE, PRODUCTION_AVATAR, PRODUCTION_AVATAR_LOOK, PRODUCTION_SETTINGS_BY_KIND, TURBO_CREDITS_PER_SECOND, TTS_CREDITS_PER_1000_CHARS, type ProductionPlan, type SegmentProductionSpec, type ScriptSegment } from "./production";
export { buildAssemblyPlan, INTRO_CARD_S, OUTRO_CARD_S, SEGMENT_GAP_S, LOUDNESS_SPEC, CAPTIONS_SPEC, type AssemblyPlan, type AssemblySegmentInput, type LowerThirdCue } from "./assembly";
export { evaluatePackage, QA_CHECKS, type QAReport, type QACheckResult, type QAMeasurements } from "./qa";
export { buildPostingPack, playlistFor, chaptersRuleFor, postingRouteFor, destinationsFor, FRESHNESS_WINDOW_DAYS, type PostingPack, type FreshnessCheck } from "./publishing";
export { summarize, type AnalyticsSummary, type JobCostSummary, type AgentRunSummary } from "./analytics";
export { DETERMINISTIC_PLAN_BANNER, type PipelineOutcome, type PipelineOptions } from "./shared";

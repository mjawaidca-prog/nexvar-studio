import Link from "next/link";
import { getApprovals, listJobs } from "@/lib/data";
import type { JobStatus } from "@/lib/types";
import { loadBrainFile } from "@/lib/agents/brain-pack";
import { StudioShell } from "@/components/ui/StudioShell";
import { STUDIO_NAV } from "@/components/ui/studio-nav";
import { AGENT_REGISTRY, getAgent, type AgentDefinition } from "@/lib/agents/registry";
import { routeJob } from "@/lib/agents/routing";
import { llmProviderSummary } from "@/lib/agents/llm";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<JobStatus, string> = {
  queued: "Queued",
  script_review: "Script review",
  changes_requested: "Changes requested",
  script_approved: "Script approved",
  in_production: "In production",
  package_review: "Package review",
  package_approved: "Package approved",
  posted: "Posted",
};

type AgentStateKind = "live" | "built" | "defined";

interface AgentState {
  kind: AgentStateKind;
  label: string;
  badge: string;
}

/**
 * Honest per-agent state, in operator language. This page must never claim
 * more than is true: only the Brain's routing is live today; the script
 * specialists are built code that drafts for real only once an LLM API key
 * is configured (any OpenAI-compatible provider — see lib/agents/llm.ts);
 * the Wave 3–4 pipeline agents are built code that produces
 * deterministic plans/specs/verdicts/packs — they do not execute renders,
 * ffmpeg or posts, and there is no background worker yet.
 */
function agentState(agent: AgentDefinition, llm: { configured: boolean; provider: string }): AgentState {
  const keyConfigured = llm.configured;
  switch (agent.id) {
    case "brain":
      return { kind: "live", label: "Live — the routing board below is computed from the real queue", badge: "badge ok" };
    case "lesson":
    case "shorts":
    case "promo":
    case "quiz":
      return keyConfigured
        ? { kind: "built", label: `Built — ${llm.provider} key configured, ready to draft`, badge: "badge ok" }
        : { kind: "built", label: "Built — waiting on an LLM API key to draft for real (test stub until then)", badge: "badge warn" };
    case "clone-production":
      return { kind: "built", label: "Built — production-plan module ready (locked voice/avatar, credit estimates); renders still execute in Ren sessions on the plan session — no worker yet", badge: "badge warn" };
    case "assembly":
      return { kind: "built", label: "Built — assembly-plan module ready (house recipe); ffmpeg execution still happens in Ren sessions — no worker yet", badge: "badge warn" };
    case "qa":
      return { kind: "built", label: "Built — QC checklist runs as an executable spec over measured values; the measurements are still taken in Ren sessions — no worker yet", badge: "badge warn" };
    case "publishing":
      return { kind: "built", label: "Built — posting-pack builder ready (playlists, freshness recheck); it prepares packs and never posts", badge: "badge warn" };
    case "analytics":
      return { kind: "built", label: "Built — run/credit ledger summariser ready (read-only)", badge: "badge warn" };
    case "research-facts":
      return { kind: "defined", label: "Routing target defined — no autonomous worker yet; Ren sessions do this work today", badge: "badge" };
    default:
      return { kind: "defined", label: `Design complete — Wave ${agent.wave}, not built yet`, badge: "badge" };
  }
}

const PACK_FILES: { path: string; label: string }[] = [
  { path: "brain/voice-and-style.md", label: "Voice & Style" },
  { path: "brain/rules.md", label: "Standing Rules" },
  { path: "brain/formats.md", label: "Formats" },
  { path: "brain/research-protocol.md", label: "Research Protocol" },
  { path: "brain/expertise-map.md", label: "Expertise Map" },
  { path: "brain/feedback-log.md", label: "Feedback Log" },
  { path: "brain/specialists/lesson.md", label: "Specialist pack — Lesson" },
  { path: "brain/specialists/shorts.md", label: "Specialist pack — Shorts" },
  { path: "brain/specialists/promo.md", label: "Specialist pack — Promo" },
  { path: "brain/specialists/quiz.md", label: "Specialist pack — Quiz" },
];

export default async function AgentsPage() {
  const llm = llmProviderSummary();
  const keyConfigured = llm.configured;
  const jobs = await listJobs();
  const board = await Promise.all(
    jobs.map(async (job) => {
      const approvals = await getApprovals(job.id);
      return { job, decision: routeJob(job, approvals) };
    }),
  );
  const states = AGENT_REGISTRY.map((a) => agentState(a, llm));
  const roster = AGENT_REGISTRY.map((agent, i) => ({ agent, state: states[i] }));
  const brainPair = roster.find((r) => r.agent.id === "brain") ?? null;
  const teamPairs = roster.filter((r) => r.agent.id !== "brain");
  const liveCount = states.filter((s) => s.kind === "live").length;
  const builtCount = states.filter((s) => s.kind === "built").length;
  const definedCount = states.filter((s) => s.kind === "defined").length;

  return (
    <StudioShell navigation={STUDIO_NAV} active="agents">
      <p style={{ margin: 0, fontSize: 10, fontWeight: 800, letterSpacing: "1.5px", textTransform: "uppercase", color: "#b8944b" }}>
        Studio specialists
      </p>
      <h1 style={{ marginTop: 8 }}>Agents — Stage 3</h1>
      <p className="sub">
        The specialised-agent layer, made visible. The Brain routes every job in the queue to the
        right specialist and stops work at Muhammad&apos;s two taps — agents never approve, and the
        gated agents (Production, Publishing) refuse to run on a missing or void approval.
      </p>

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <div className="stat">
          <div className="big">{AGENT_REGISTRY.length}</div>
          <div className="lbl">Agents defined</div>
        </div>
        <div className="stat">
          <div className="big">{liveCount}</div>
          <div className="lbl">Live now (Brain routing)</div>
        </div>
        <div className="stat">
          <div className="big">{builtCount}</div>
          <div className="lbl">Agents built (code)</div>
        </div>
        <div className="stat">
          <div className="big">{definedCount}</div>
          <div className="lbl">Defined — later waves</div>
        </div>
        <div className="stat">
          <div className="big">{keyConfigured ? llm.provider : "Not set"}</div>
          <div className="lbl">{keyConfigured ? `LLM key — ${llm.model}` : "LLM key (specialist drafting)"}</div>
        </div>
      </div>

      <div className="card" style={{ borderLeft: "3px solid var(--gold)" }}>
        <h3>Read this page honestly</h3>
        <p className="meta" style={{ margin: 0 }}>
          The routing board below is real — computed live from the queue and the approval records.
          No agent runs on its own yet: there is no background worker, and the script specialists
          draft for real only once an LLM API key is added in Vercel (OpenAI, SenseNova, or
          another compatible provider). Waves 3–4 (Production,
          Assembly, QA, Publishing, Analytics) are now built modules that produce deterministic
          plans, checklists, verdicts and packs — execution (renders, ffmpeg, posting) still
          happens in Ren sessions and at the Social Media Desk, not inside this app.
        </p>
      </div>

      <h2 style={{ marginTop: 28 }}>Brain routing board — who holds the next move</h2>
      {board.map(({ job, decision }) => (
        <div className="card" key={job.id}>
          <div className="row spread">
            <h3>
              <Link href={`/jobs/${job.id}`}>{job.title}</Link>
            </h3>
            <span className="badge">{STATUS_LABEL[job.status]}</span>
          </div>
          <p style={{ margin: "6px 0" }}>
            Next:{" "}
            <strong>
              {decision.waitingOn === "muhammad"
                ? "Muhammad — his tap"
                : decision.agent
                  ? getAgent(decision.agent).name
                  : "Nobody — pipeline complete"}
            </strong>
          </p>
          <p className="meta" style={{ margin: 0 }}>{decision.reason}</p>
        </div>
      ))}

      {brainPair && (
        <>
          <h2 style={{ marginTop: 28 }}>Your lead</h2>
          <div className="card" style={{ borderLeft: "3px solid var(--gold)", marginBottom: 0 }}>
            <div className="row spread">
              <h3>{brainPair.agent.name} — your lead</h3>
              <span className="row">
                <span className="badge gold">Wave {brainPair.agent.wave}</span>
                <span className={brainPair.state.badge}>{brainPair.state.label}</span>
              </span>
            </div>
            <p style={{ margin: "6px 0" }}>{brainPair.agent.purpose}</p>
            <p style={{ margin: "6px 0" }}>
              The Brain routes and supervises all work in this studio — it assigns each job to the
              right specialist, sequences the pipeline, and stops everything at your two taps. You
              don&apos;t choose an agent for each task: the Brain routes it, and the specialists
              below are its team.
            </p>
            <p className="meta" style={{ margin: "4px 0" }}>
              Outputs: {brainPair.agent.outputs.join(" · ")}
            </p>
            <p className="meta" style={{ margin: 0 }}>Gate: {brainPair.agent.gateNote}</p>
          </div>
        </>
      )}

      <h2 style={{ marginTop: 28 }}>The team — specialists under the Brain</h2>
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))" }}>
      {teamPairs.map(({ agent, state }) => (
        <div className="card" key={agent.id} style={{ marginBottom: 0 }}>
          <div className="row spread">
            <h3>{agent.name}</h3>
            <span className="row">
              <span className="badge gold">Wave {agent.wave}</span>
              <span className={state.badge}>{state.label}</span>
            </span>
          </div>
          <p style={{ margin: "6px 0" }}>{agent.purpose}</p>
          <p className="meta" style={{ margin: "4px 0" }}>
            Outputs: {agent.outputs.join(" · ")}
          </p>
          <p className="meta" style={{ margin: 0 }}>Gate: {agent.gateNote}</p>
        </div>
      ))}
      </div>

      <h2 style={{ marginTop: 28 }}>Brain training pack</h2>
      <div className="card">
        <p className="meta" style={{ marginTop: 0 }}>
          The documents every specialist loads before drafting — Muhammad&apos;s voice, rules and
          formats, plus one pack per script specialist. Line counts are read from the live files.
        </p>
        {PACK_FILES.map((f) => {
          const text = loadBrainFile(f.path);
          const lines = text ? text.split("\n").length : 0;
          return (
            <div className="row spread" key={f.path} style={{ padding: "4px 0" }}>
              <span>{f.label}</span>
              <span className="meta">{lines > 0 ? `${lines} lines` : "missing"}</span>
            </div>
          );
        })}
      </div>
    </StudioShell>
  );
}

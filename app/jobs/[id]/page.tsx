import Link from "next/link";
import { notFound } from "next/navigation";
import { setJobScene } from "@/lib/actions";
import { getApprovalState, getFactsForJob, getJob } from "@/lib/data";
import { missingRequiredAssets, PRODUCTION_MODE_LABEL } from "@/lib/recorded";
import { getScene, SCENES } from "@/lib/scenes";
import { productionStyleInfo } from "@/lib/production-styles";
import { StudioShell } from "@/components/ui/StudioShell";
import { STUDIO_NAV } from "@/components/ui/studio-nav";

export const dynamic = "force-dynamic";

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) notFound();

  const facts = await getFactsForJob(job);
  const scriptState = await getApprovalState(job, "script");
  const packageState = await getApprovalState(job, "package");

  return (
    <StudioShell navigation={STUDIO_NAV} active="inbox">
      <p className="meta">
        <Link href="/inbox">← Production Inbox</Link>
      </p>
      <h1>{job.title}</h1>
      <p className="sub">{job.scriptSummary}</p>
      {job.sourceIdeaId && (
        <p className="meta">
          Origin: created from a{" "}
          <Link href="/research">Research Desk idea</Link> — its claims are unverified until
          checked against the Fact Registry in this job&apos;s flow.
        </p>
      )}

      <div className="stat-grid">
        <div className="stat">
          <div className="lbl">Status</div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>{job.status.replaceAll("_", " ")}</div>
        </div>
        <div className="stat">
          <div className="lbl">Channel</div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>{job.channelSlug}</div>
        </div>
        <div className="stat">
          <div className="lbl">Production mode</div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>{PRODUCTION_MODE_LABEL[job.productionMode]}</div>
        </div>
        <div className="stat">
          <div className="lbl">Execution plane</div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>{job.claimedBy ?? "Unclaimed"}</div>
        </div>
        <div className="stat">
          <div className="lbl">Package cost</div>
          <div className="big">{job.packageInfo ? job.packageInfo.creditCost : "—"}</div>
          <div className="lbl">credits (measured)</div>
        </div>
      </div>

      {job.statusNote && (
        <div className="card" style={{ marginTop: 16 }}>
          <strong>Status note:</strong> {job.statusNote}
        </div>
      )}

      {job.productionMode === "recorded_footage" ? (
        <>
          <h2>Input assets (recordings)</h2>
          <div className="card">
            {job.inputAssets.length === 0 && (
              <p className="meta" style={{ marginTop: 0 }}>
                No recordings registered yet — a recorded-mode job cannot render until its
                required assets are registered with a path and a hash.
              </p>
            )}
            {job.inputAssets.map((a) => (
              <div className="fact" key={a.id}>
                <strong>{a.label}</strong>{" "}
                <span className="badge">{a.role}</span>{" "}
                {a.required ? <span className="badge warn">required</span> : <span className="badge">optional</span>}
                <div className="meta">
                  Path: {a.path || "(none)"} · SHA-256:{" "}
                  {a.sha256 ? `${a.sha256.slice(0, 12)}…` : "not hashed yet"} · Duration:{" "}
                  {a.durationS !== null ? `${a.durationS}s` : "unknown"}
                </div>
              </div>
            ))}
            <p style={{ marginBottom: 0 }}>
              {(() => {
                const missing = missingRequiredAssets(job);
                return missing.length > 0 ? (
                  <>
                    <strong>Missing required assets:</strong>{" "}
                    {missing.map((a) => a.label || a.id).join(", ")} — the render stops and
                    names these; nothing is substituted.
                  </>
                ) : (
                  "All required assets are registered (path + hash)."
                );
              })()}
            </p>
          </div>
        </>
      ) : (
        <p className="meta" style={{ marginTop: 16 }}>
          Renders for this job use the HeyGen path (avatar/voice plan session).
        </p>
      )}

      <h2>Production style</h2>
      <div className="card">
        <p className="meta" style={{ marginTop: 0 }}>
          <strong>{productionStyleInfo(job.productionStyle).name}</strong> —{" "}
          {productionStyleInfo(job.productionStyle).blurb}. Chosen on the{" "}
          <Link href={`/jobs/${job.id}/script`}>Script Review screen</Link>, beside the
          approval panel, before production spends anything.
        </p>
      </div>

      <h2>Presenter setting</h2>
      <div className="card">
        <p className="meta" style={{ marginTop: 0 }}>
          Where the avatar presents from (CloneIQ-style scene selection). Assembly composites the
          avatar over the setting&rsquo;s plate — see studio-kit/SCENES.md. Current:{" "}
          <strong>{getScene(job.sceneId).name}</strong>
        </p>
        <form action={setJobScene}>
          <input type="hidden" name="jobId" value={job.id} />
          {SCENES.map((s) => (
            <label key={s.id} style={{ display: "block", marginBottom: 10 }}>
              <input
                type="radio"
                name="sceneId"
                value={s.id}
                defaultChecked={job.sceneId === s.id}
              />{" "}
              <strong>{s.name}</strong>{" "}
              <span className="badge">{s.method === "plate-composite" ? "Plate composite" : "Plate now · true look needs photos"}</span>
              <div className="meta" style={{ marginLeft: 24 }}>
                {s.description} Best for: {s.bestFor.join(", ").replaceAll("_", " ")}.
              </div>
            </label>
          ))}
          <div className="row" style={{ marginTop: 12 }}>
            <button type="submit">Save setting</button>
          </div>
        </form>
      </div>

      <h2>The two taps</h2>
      <div className="card">
        <div className="row spread">
          <div>
            <strong>Tap 1 — Script</strong>{" "}
            {scriptState.current ? (
              <span className="badge ok">Approved · hash matches</span>
            ) : scriptState.voided ? (
              <span className="badge bad">Approval void — script changed</span>
            ) : (
              <span className="badge warn">Awaiting decision</span>
            )}
            <div className="hash">current script hash: {scriptState.currentHash}</div>
          </div>
          <Link className="btn" href={`/jobs/${job.id}/script`}>
            Open script review
          </Link>
        </div>
      </div>
      <div className="card">
        <div className="row spread">
          <div>
            <strong>Tap 2 — Package</strong>{" "}
            {!job.packageInfo ? (
              <span className="badge">No package yet</span>
            ) : packageState.current ? (
              <span className="badge ok">Approved · hash matches</span>
            ) : packageState.voided ? (
              <span className="badge bad">Approval void — package changed</span>
            ) : (
              <span className="badge warn">Awaiting decision</span>
            )}
            {job.packageInfo && <div className="hash">current package hash: {packageState.currentHash}</div>}
          </div>
          <Link className="btn" href={`/jobs/${job.id}/package`}>
            Open package review
          </Link>
        </div>
      </div>

      <h2>Linked facts (Fact Registry)</h2>
      <div className="card">
        {facts.length === 0 && <p className="meta">No facts linked yet — a script cannot go to review without them.</p>}
        {facts.map((f) => (
          <div className="fact" key={f.id}>
            <strong>{f.statement}</strong>
            <div>
              Value: <strong>{f.value}</strong>
              {f.taxYear ? ` · Tax year ${f.taxYear}` : ""} · Retrieved {f.retrievedOn}
            </div>
            <div className="excerpt">“{f.sourceExcerpt}”</div>
            <div className="meta">Source: {f.sourceUrl}</div>
          </div>
        ))}
      </div>
    </StudioShell>
  );
}

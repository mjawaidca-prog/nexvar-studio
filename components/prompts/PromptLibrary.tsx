"use client";

/**
 * Prompt Library UI (combined brief §12).
 * Owner-managed templates: search, category filter, create/edit with
 * version history, purpose/inputs preview, and an explicit flag when a
 * template's use sends content to a model. The library NEVER invokes a
 * template — there is no run button, by design.
 */

import { useMemo, useState } from "react";
import { deletePromptTemplate, savePromptTemplate, seedPromptLibrary } from "@/lib/research-actions";
import { inputMismatch } from "@/lib/prompts";
import type { PromptTemplate, PromptTemplateVersion } from "@/lib/types";
import { StudioBadge, StudioButton, StudioDate, studioSurface } from "@/components/ui/studio-primitives";
import { cn } from "@/lib/utils";

const inputCls = "min-h-11 rounded-md border border-[#d4dae4] bg-white px-3 text-sm font-normal text-[#19243a]";
const labelCls = "grid gap-1 text-[13px] font-semibold text-[#19243a]";

function TemplateForm({ template, onDone }: { template?: PromptTemplate; onDone?: () => void }) {
  const mm = template ? inputMismatch(template) : { unusedDeclared: [] as string[], undeclaredUsed: [] as string[] };
  const mismatch = [...mm.undeclaredUsed, ...mm.unusedDeclared];
  return (
    <form action={savePromptTemplate} className={cn(studioSurface, "grid gap-3 p-5")} aria-label={template ? `Edit ${template.title}` : "New prompt template"}>
      {template && <input type="hidden" name="templateId" value={template.id} />}
      <h3 className="m-0 text-[15px] font-bold text-[#19243a]">{template ? `Edit — ${template.title}` : "New template"}</h3>
      <div className="grid gap-3 md:grid-cols-2">
        <label className={labelCls}>
          Title *
          <input name="title" required defaultValue={template?.title ?? ""} className={inputCls} />
        </label>
        <label className={labelCls}>
          Category
          <input name="category" defaultValue={template?.category ?? ""} placeholder="YouTube / Short form / LinkedIn / Voice & style" className={inputCls} />
        </label>
      </div>
      <label className={labelCls}>
        Description
        <input name="description" defaultValue={template?.description ?? ""} className={inputCls}
          placeholder="What this template is for, in one line" />
      </label>
      <label className={labelCls}>
        Body *
        <textarea name="body" required rows={6} defaultValue={template?.body ?? ""}
          className="rounded-md border border-[#d4dae4] bg-white px-3 py-2 text-sm font-normal text-[#19243a]"
          placeholder="Use {{placeholders}} for the inputs the template needs." />
      </label>
      <label className={labelCls}>
        Inputs (JSON array)
        <textarea name="inputs" rows={3} defaultValue={template ? JSON.stringify(template.inputs, null, 1) : "[]"}
          className="rounded-md border border-[#d4dae4] bg-white px-3 py-2 font-mono text-[13px] font-normal text-[#19243a]" />
        <span className="text-xs font-normal text-[#798398]">
          e.g. [{`{"name":"topic","description":"What the piece is about","required":true}`}]
        </span>
      </label>
      <div className="grid gap-3 md:grid-cols-2">
        <label className={labelCls}>
          Tags (comma separated)
          <input name="tags" defaultValue={template?.tags.join(", ") ?? ""} className={inputCls} />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-[13px] font-semibold text-[#19243a]">
          <input name="sendsToModel" type="checkbox" defaultChecked={template?.sendsToModel ?? false} className="size-4" />
          Using this template sends content to a model
        </label>
      </div>
      {mismatch.length > 0 && (
        <p className="m-0 text-[13px] text-[#b45309]">
          Heads-up: placeholder(s) {mismatch.map((m) => `{{${m}}}`).join(", ")} appear in the body but are not
          declared as inputs (or vice versa). Saving is allowed — the warning travels with the template.
        </p>
      )}
      <div className="flex gap-2">
        <StudioButton type="submit" variant="primary">{template ? "Save new version" : "Create template"}</StudioButton>
        {onDone && <StudioButton type="button" onClick={onDone}>Cancel</StudioButton>}
      </div>
    </form>
  );
}

export function PromptLibrary({
  templates, versionsByTemplate, error, notice,
}: {
  templates: PromptTemplate[];
  versionsByTemplate: Record<string, PromptTemplateVersion[]>;
  error?: string;
  notice?: string;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [showNew, setShowNew] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);

  const categories = useMemo(() => [...new Set(templates.map((t) => t.category).filter(Boolean))], [templates]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates.filter((t) => {
      if (category !== "all" && t.category !== category) return false;
      if (!q) return true;
      return `${t.title} ${t.description} ${t.category} ${t.tags.join(" ")}`.toLowerCase().includes(q);
    });
  }, [templates, query, category]);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="m-0 text-[10px] font-extrabold uppercase tracking-[1.5px] text-[#b8944b]">Studio resources</p>
          <h1 className="mb-1 mt-2 text-[30px] font-bold tracking-tight text-[#19243a]">Prompt library</h1>
          <p className="m-0 max-w-[640px] text-sm leading-relaxed text-[#798398]">
            Your reusable prompts, kept with their version history. The library stores and shows —
            it never runs a prompt, approves anything, or spends credits.
          </p>
        </div>
        <StudioButton type="button" variant="primary" onClick={() => setShowNew((v) => !v)} aria-expanded={showNew}>
          + New template
        </StudioButton>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-[10px] border border-[#f3c6c2] bg-[#fbe7e5] px-4 py-3 text-sm text-[#b3261e]">{error}</p>
      )}
      {notice && (
        <p role="status" className="mt-4 rounded-[10px] border border-[#bfe3cc] bg-[#e9f7f1] px-4 py-3 text-sm text-[#2f7a56]">{notice}</p>
      )}

      {templates.length === 0 ? (
        <div className={cn(studioSurface, "mt-6 p-6")}>
          <h2 className="m-0 text-lg font-semibold text-[#19243a]">The library is empty</h2>
          <p className="mb-4 text-sm leading-6 text-[#53617a]">
            Load the four original Nexvar starter templates (educational script, Shorts hooks, LinkedIn
            post, voice guide) or write your own below.
          </p>
          <form action={seedPromptLibrary}>
            <StudioButton type="submit" variant="primary">Load starter templates</StudioButton>
          </form>
        </div>
      ) : (
        <>
          <div className="mb-4 mt-6 flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="prompt-search">Search prompts</label>
            <input id="prompt-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="⌕  Search prompts, tags, categories"
              className="min-h-11 min-w-[230px] flex-1 rounded-[10px] border border-[#e4e7ec] bg-white px-3.5 text-sm text-[#27344a]" />
            <button type="button" onClick={() => setCategory("all")} aria-pressed={category === "all"}
              className={cn("min-h-11 rounded-full border px-3.5 text-xs font-semibold",
                category === "all" ? "border-[#263c68] bg-[#263c68] text-white" : "border-[#e7eaf0] bg-white text-[#748093]")}>
              All
            </button>
            {categories.map((c) => (
              <button key={c} type="button" onClick={() => setCategory(c)} aria-pressed={category === c}
                className={cn("min-h-11 rounded-full border px-3.5 text-xs font-semibold",
                  category === c ? "border-[#263c68] bg-[#263c68] text-white" : "border-[#e7eaf0] bg-white text-[#748093]")}>
                {c}
              </button>
            ))}
          </div>
          {visible.length === 0 ? (
            <div className={cn(studioSurface, "p-8 text-center text-sm text-[#929cad]")}>No templates match your search.</div>
          ) : (
            <div className="grid gap-4">
              {visible.map((t) => {
                const mm = inputMismatch(t);
                const mismatch = [...mm.undeclaredUsed, ...mm.unusedDeclared];
                const versions = versionsByTemplate[t.id] ?? [];
                return (
                  <article key={t.id} className={cn(studioSurface, "p-5")}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="m-0 text-[15px] font-bold text-[#19243a]">{t.title}</h3>
                        {t.description && <p className="mb-0 mt-1 text-[13px] text-[#53617a]">{t.description}</p>}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {t.category && <StudioBadge tone="blue">{t.category}</StudioBadge>}
                        <StudioBadge>v{t.currentVersion}</StudioBadge>
                        {t.sendsToModel
                          ? <StudioBadge tone="amber">Sends content to a model</StudioBadge>
                          : <StudioBadge tone="green">Reference only — sends nothing</StudioBadge>}
                      </div>
                    </div>
                    <div className="mt-3 text-[13px] leading-6 text-[#53617a]">
                      <p className="m-0">
                        <strong className="text-[#19243a]">Inputs:</strong>{" "}
                        {t.inputs.length === 0
                          ? "none declared"
                          : t.inputs.map((i) => `${i.name} ({{${i.name}}}${i.required ? ", required" : ""}${i.description ? ` — ${i.description}` : ""})`).join(" · ")}
                      </p>
                      {t.tags.length > 0 && <p className="m-0"><strong className="text-[#19243a]">Tags:</strong> {t.tags.join(", ")}</p>}
                      {mismatch.length > 0 && (
                        <p className="m-0 text-[#b45309]">
                          Placeholder/input mismatch: {mismatch.map((m) => `{{${m}}}`).join(", ")} — declared inputs and body placeholders disagree.
                        </p>
                      )}
                      <p className="m-0 text-xs text-[#96a0af]">Updated <StudioDate value={t.updatedAt} /></p>
                    </div>
                    <details className="mt-3">
                      <summary className="cursor-pointer text-sm font-semibold text-[#4667d8]">Preview body</summary>
                      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-[#f6f7f8] p-3 text-[13px] leading-6 text-[#33415c]">{t.body}</pre>
                    </details>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <StudioButton type="button" onClick={() => setEditingId(editingId === t.id ? null : t.id)} aria-expanded={editingId === t.id}>
                        Edit
                      </StudioButton>
                      <StudioButton type="button" onClick={() => setHistoryId(historyId === t.id ? null : t.id)} aria-expanded={historyId === t.id}>
                        Version history ({versions.length})
                      </StudioButton>
                      <form action={deletePromptTemplate}>
                        <input type="hidden" name="templateId" value={t.id} />
                        <StudioButton type="submit">Delete</StudioButton>
                      </form>
                    </div>
                    {editingId === t.id && (
                      <div className="mt-4">
                        <TemplateForm template={t} onDone={() => setEditingId(null)} />
                      </div>
                    )}
                    {historyId === t.id && (
                      <div className="mt-4 grid gap-2">
                        {versions.length === 0 ? (
                          <p className="m-0 text-sm text-[#798398]">No version rows recorded for this template.</p>
                        ) : versions.map((v) => (
                          <details key={v.id} className="rounded-md border border-[#e9ebef] p-3">
                            <summary className="cursor-pointer text-sm font-semibold text-[#19243a]">
                              v{v.version} — {v.title} · <StudioDate value={v.createdAt} />
                            </summary>
                            <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap text-[13px] leading-6 text-[#53617a]">{v.body}</pre>
                          </details>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {showNew && (
        <div className="mt-6">
          <TemplateForm onDone={() => setShowNew(false)} />
        </div>
      )}
    </>
  );
}

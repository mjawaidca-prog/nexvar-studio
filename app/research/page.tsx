import {
  latestAnalyses,
  listIdeas,
  listJobs,
  listReferences,
  listResearchConfigs,
  listResearchRuns,
} from "@/lib/data";
import { ResearchDesk, type IdeaView } from "@/components/research/ResearchDesk";
import { StudioShell } from "@/components/ui/StudioShell";
import { STUDIO_NAV } from "@/components/ui/studio-nav";

export const dynamic = "force-dynamic";

/**
 * Research Desk (combined brief §3 + §11C). All data is real: configs,
 * runs, references, analyses and ideas come from the data layer (Supabase
 * in production, the mock store locally). Nothing here is seeded sample
 * content — an empty desk says so, plainly.
 */
export default async function ResearchPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string; jobCreated?: string }>;
}) {
  const { error, notice, jobCreated } = await searchParams;
  const [configs, runs, references, analyses, ideas, jobs] = await Promise.all([
    listResearchConfigs(),
    listResearchRuns(),
    listReferences(),
    latestAnalyses(),
    listIdeas(),
    listJobs(),
  ]);

  const channelSlugs = [...new Set([
    ...jobs.map((j) => j.channelSlug),
    ...configs.map((c) => c.channelSlug).filter((s): s is string => Boolean(s)),
  ])].sort();

  const refById = new Map(references.map((r) => [r.id, r]));
  const cfgById = new Map(configs.map((c) => [c.id, c]));
  const ideaViews: IdeaView[] = ideas.map((idea) => {
    const ref = idea.referenceId ? refById.get(idea.referenceId) ?? null : null;
    return {
      idea,
      area: idea.configId ? cfgById.get(idea.configId)?.area ?? null : null,
      reference: ref
        ? {
            title: ref.title,
            sourceUrl: ref.sourceUrl,
            platform: ref.platform,
            creator: ref.creator,
            accessibility: ref.accessibility,
            metrics: ref.metrics,
          }
        : null,
      analysis: ref ? analyses.get(ref.id) ?? null : null,
    };
  });

  return (
    <StudioShell navigation={STUDIO_NAV} active="research">
      <ResearchDesk
        configs={configs}
        runs={runs}
        references={references}
        analyses={Object.fromEntries(analyses)}
        ideas={ideaViews}
        channelSlugs={channelSlugs}
        error={error}
        notice={notice}
        jobCreated={jobCreated}
      />
    </StudioShell>
  );
}

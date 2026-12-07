import { listPromptTemplates, listPromptVersions } from "@/lib/data";
import type { PromptTemplateVersion } from "@/lib/types";
import { PromptLibrary } from "@/components/prompts/PromptLibrary";
import { StudioShell } from "@/components/ui/StudioShell";
import { STUDIO_NAV } from "@/components/ui/studio-nav";

export const dynamic = "force-dynamic";

/**
 * Prompt Library (combined brief §12). Owner-managed templates with
 * version history. The library is deliberately inert: no invocation,
 * no model calls, no approvals, no spend — it stores and shows.
 */
export default async function PromptsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { error, notice } = await searchParams;
  const templates = await listPromptTemplates();
  const versionsByTemplate: Record<string, PromptTemplateVersion[]> = {};
  await Promise.all(templates.map(async (t) => {
    versionsByTemplate[t.id] = await listPromptVersions(t.id);
  }));

  return (
    <StudioShell navigation={STUDIO_NAV} active="prompts">
      <PromptLibrary templates={templates} versionsByTemplate={versionsByTemplate} error={error} notice={notice} />
    </StudioShell>
  );
}

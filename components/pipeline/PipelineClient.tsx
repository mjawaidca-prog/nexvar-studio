"use client";

/**
 * Adapter: feeds Pipeline from the real data layer. The server page
 * passes lib/data.ts jobs straight through (canonical types, no field
 * translation) after applying the shared statusNote rule (see
 * app/pipeline/page.tsx). onOpenJob is navigation only — the board has
 * no save callbacks, matching the brief.
 */
import { useRouter } from "next/navigation";
import type { Job } from "@/lib/types";
import { Pipeline } from "./Pipeline";

export function PipelineClient({ jobs }: { jobs: Job[] }) {
  const router = useRouter();
  return (
    <Pipeline jobs={jobs} onOpenJob={(jobId) => router.push(`/jobs/${jobId}`)} />
  );
}

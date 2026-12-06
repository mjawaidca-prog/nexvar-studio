"use client";

/**
 * Adapter: feeds AssetLibrary from the real data layer (canonical types,
 * no field translation). onOpenJob is navigation only.
 */
import { useRouter } from "next/navigation";
import type { Job } from "@/lib/types";
import { AssetLibrary } from "./AssetLibrary";

export function AssetsClient({ jobs }: { jobs: Job[] }) {
  const router = useRouter();
  return (
    <AssetLibrary
      jobs={jobs}
      onOpenJob={(jobId) => router.push(`/jobs/${jobId}`)}
    />
  );
}

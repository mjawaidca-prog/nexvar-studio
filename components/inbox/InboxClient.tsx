"use client";

/**
 * Adapter: feeds ProductionInbox from the real data layer (the server page
 * passes lib/data.ts results straight through — lib/types.ts Job and
 * CreditEntry are field-identical to the shapes the screen was drafted
 * against, so no field translation is needed).
 *
 * onOpenJob navigates to the existing job page. onParkJob is SESSION-ONLY:
 * the real app has no park action and no parked status, so parking hides
 * the row for this session and says so — nothing is written anywhere.
 * A persisted park is a data-layer decision, not a presentation one.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CreditEntry, Job } from "@/lib/types";
import { ProductionInbox } from "./ProductionInbox";
import { bodyCopy, StudioButton } from "@/components/ui/studio-primitives";
import { cn } from "@/lib/utils";

export function InboxClient({
  jobs,
  creditEntries,
}: {
  jobs: Job[];
  creditEntries: CreditEntry[];
}) {
  const router = useRouter();
  const [parked, setParked] = useState<ReadonlySet<string>>(() => new Set());
  const visible = jobs.filter((job) => !parked.has(job.id));

  return (
    <>
      <ProductionInbox
        jobs={visible}
        creditEntries={creditEntries}
        onOpenJob={(jobId) => router.push(`/jobs/${jobId}`)}
        onParkJob={(jobId) =>
          setParked((prev) => {
            const next = new Set(prev);
            next.add(jobId);
            return next;
          })
        }
      />
      {parked.size > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className={cn(bodyCopy, "m-0")}>
            {parked.size} job{parked.size === 1 ? "" : "s"} parked for this
            session only — parking is not saved; there is no park action in
            the data layer yet.
          </p>
          <StudioButton onClick={() => setParked(new Set())}>
            Restore parked
          </StudioButton>
        </div>
      )}
    </>
  );
}

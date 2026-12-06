"use client";

/**
 * Adapter: feeds ScriptReview from the real data layer and wires its
 * callbacks to the REAL approval flow — the existing server actions in
 * lib/actions.ts (approveScript / requestScriptChanges). Those actions
 * recompute the content hash server-side at decision time and record the
 * approval row; enforcement (hash binding, RLS decided_by = auth.uid())
 * stays exactly where it is today. This wrapper adds no approval logic.
 *
 * Callback contract (matches ApprovalPanel's assumption): the promise
 * resolves only after the server action has completed (the save is
 * confirmed), then router.refresh() pulls the authoritative approval
 * state back as new props — the badge never changes from the callback
 * alone. If the session has expired, the action redirects to /signin,
 * which the router performs instead of a refresh.
 *
 * The blueprint's script-stage gates (a script must exist, and its facts
 * must be linked) are passed as blockReasons so the panel disables
 * approval and states why — the same gates the legacy page enforced by
 * disabling its button.
 */
import { useRouter } from "next/navigation";
import { approveScript, requestScriptChanges } from "@/lib/actions";
import type { ApprovalState, Fact, Job } from "@/lib/types";
import { ScriptReview } from "./ScriptReview";

export function ScriptReviewClient({
  job,
  facts,
  approvalState,
}: {
  job: Job;
  facts: Fact[];
  approvalState: ApprovalState;
}) {
  const router = useRouter();

  const blockReasons: string[] = [
    ...(!job.scriptText.trim()
      ? ["No script text yet — there is nothing to approve."]
      : []),
    ...(facts.length === 0
      ? [
          "No facts are linked to this script — under the fact gate, a script cannot be approved until its facts are linked.",
        ]
      : []),
  ];

  async function decide(
    action: (formData: FormData) => Promise<void>,
    note?: string,
  ) {
    const formData = new FormData();
    formData.set("jobId", job.id);
    if (note) formData.set("note", note);
    await action(formData);
    router.refresh();
  }

  return (
    <ScriptReview
      job={job}
      facts={facts}
      approvalState={approvalState}
      blockReasons={blockReasons}
      onApprove={() => decide(approveScript)}
      onRequestChanges={(note) => decide(requestScriptChanges, note)}
    />
  );
}

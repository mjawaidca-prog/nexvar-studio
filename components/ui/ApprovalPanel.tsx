"use client";

// Assumption: callbacks resolve only after a successful save and reject on failure; voided overrides current if both are true.
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import type { ApprovalState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { focusRing, StudioButton, StudioDate, studioSurface } from "./studio-primitives";

type Action = "approve" | "changes";
type Notice = { text: string; tone: "success" | "error" };
export type ApprovalCallback = () => void | Promise<void>;
export type ChangesCallback = (note: string) => void | Promise<void>;

type Props = {
  stage: "script" | "package";
  approvalState: ApprovalState;
  onApprove: ApprovalCallback;
  onRequestChanges: ChangesCallback;
  blockReasons?: readonly string[];
};

export function ApprovalPanel({ stage, approvalState, onApprove, onRequestChanges, blockReasons = [] }: Props) {
  const [pending, setPending] = useState<Action | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [note, setNote] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dialogError, setDialogError] = useState("");
  const inFlight = useRef<Action | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  const { current, voided, latest } = approvalState;
  const isCurrent = current && !voided;
  const blocked = !isCurrent && blockReasons.length > 0;

  async function approve() {
    if (inFlight.current || isCurrent || blocked) return;
    inFlight.current = "approve";
    setPending("approve");
    setNotice(null);
    try {
      await onApprove();
      // A save notice does not change the approval badge; the parent must return new props.
      setNotice({ text: "Approval saved.", tone: "success" });
    } catch {
      setNotice({ text: "Could not save the approval. Try again.", tone: "error" });
    } finally {
      inFlight.current = null;
      setPending(null);
    }
  }

  async function requestChanges(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = note.trim();
    if (inFlight.current || isCurrent || !trimmed) return;
    inFlight.current = "changes";
    setPending("changes");
    setDialogError("");
    setNotice(null);
    try {
      await onRequestChanges(trimmed);
      setDialogOpen(false);
      setNote("");
      setNotice({ text: "Change request saved.", tone: "success" });
    } catch {
      setDialogError("Could not save the change request. Your note is still here. Try again.");
    } finally {
      inFlight.current = null;
      setPending(null);
    }
  }

  function changeDialogOpen(open: boolean) {
    if (!open && inFlight.current === "changes") return;
    if (open && (isCurrent || inFlight.current)) return;
    setDialogOpen(open);
    setDialogError("");
    if (open) {
      setNote("");
      setNotice(null);
    }
  }

  return <section aria-labelledby={id + "-heading"}
    className={cn(studioSurface, "sticky bottom-0 z-10 space-y-3 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lg md:static md:p-4 md:shadow-none")}>
    <h2 id={id + "-heading"} ref={heading} tabIndex={-1}
      className={cn("m-0 text-base font-semibold", focusRing)}>Approval</h2>
    {voided && <div className="flex gap-2 rounded-md border border-[#d9b45c] bg-[#fcf4df] p-3 text-sm text-[#856b35]">
      <AlertTriangle size={17} aria-hidden="true" className="mt-0.5 shrink-0" />
      <p className="m-0">{stage === "script"
        ? "This script changed after it was approved — the earlier approval no longer applies"
        : "This package changed after it was approved — the earlier approval no longer applies"}</p>
    </div>}
    {isCurrent && <div className="flex flex-wrap items-center gap-2 rounded-md border border-[#bfe3cc] bg-[#e9f7f1] p-3 text-sm text-[#2f7a56]">
      <CheckCircle2 size={17} aria-hidden="true" />
      <strong>{stage === "script" ? "Script approved" : "Package approved"}</strong>
      {latest && <span className="tabular-nums">on <StudioDate value={latest.decidedAt} /></span>}
    </div>}
    {blocked && <ul id={id + "-blockers"} className="m-0 grid list-disc gap-1 rounded-md border border-[#d9b45c] bg-[#fcf4df] py-2 pr-3 pl-7 text-sm text-[#856b35]">
      {blockReasons.map((reason) => <li key={reason}>{reason}</li>)}
    </ul>}
    <div className="flex flex-wrap gap-2">
      <StudioButton variant="primary" disabled={isCurrent || pending !== null || blocked}
        aria-describedby={blocked ? id + "-blockers" : undefined}
        onClick={() => void approve()}>
        {pending === "approve" ? "Saving approval…" : stage === "script" ? "Approve script" : "Approve package"}
      </StudioButton>
      <Dialog.Root open={dialogOpen && !isCurrent} onOpenChange={changeDialogOpen}>
        <Dialog.Trigger asChild>
          <StudioButton ref={trigger} disabled={isCurrent || pending !== null}>Request changes</StudioButton>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/70" />
          <Dialog.Content className={cn("studio-ui fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg -translate-1/2 overflow-y-auto p-5 text-[#19243a] shadow-xl", studioSurface)}
            onEscapeKeyDown={(event) => { if (inFlight.current === "changes") event.preventDefault(); }}
            onPointerDownOutside={(event) => { if (inFlight.current === "changes") event.preventDefault(); }}
            onCloseAutoFocus={(event) => {
              if (trigger.current?.disabled) {
                event.preventDefault();
                heading.current?.focus();
              }
            }}>
            <Dialog.Title className="m-0 text-lg font-semibold">Request changes</Dialog.Title>
            <Dialog.Description className="mt-2 mb-4 text-sm text-[#53617a]">Describe what should change before you approve this {stage}.</Dialog.Description>
            <form onSubmit={(event) => void requestChanges(event)} className="grid gap-3">
              <label htmlFor={id + "-note"} className="text-sm font-semibold">Requested changes</label>
              <textarea id={id + "-note"} value={note} onChange={(event) => setNote(event.target.value)}
                rows={5} required readOnly={pending === "changes"}
                className={cn("box-border min-h-28 w-full resize-y rounded-md border border-[#c9d2df] bg-[#f6f7f8] p-3 font-[inherit] text-sm text-[#19243a]", focusRing)} />
              <div aria-live="polite" aria-atomic="true" className="text-sm text-[#856b35]">
                {dialogError || (pending === "changes" ? "Saving change request…" : "")}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Dialog.Close asChild><StudioButton disabled={pending === "changes"}>Cancel</StudioButton></Dialog.Close>
                <StudioButton type="submit" variant="primary" disabled={pending !== null || !note.trim()}>
                  {pending === "changes" ? "Saving change request…" : "Send change request"}
                </StudioButton>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
    <div aria-live="polite" aria-atomic="true" className={cn("empty:m-0 text-sm",
      notice?.tone === "error" ? "text-[#856b35]" : "text-[#53617a]")}>
      {notice?.text ?? (pending === "approve" ? "Saving approval…" : "")}
    </div>
  </section>;
}

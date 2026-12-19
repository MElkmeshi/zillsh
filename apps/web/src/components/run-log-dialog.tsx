"use client";

import { useMemo, useState } from "react";
import { StatusPill, statusWords } from "@/components/kit/status-pill";
import { LogPanel } from "@/components/log-panel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRunLog, type RunLog } from "@/hooks/use-run-log";
import { failureStart } from "@/lib/run-failure";

/**
 * A run to show: the server it ran on, the dialog's title and its one line of
 * description, and the words for its status (a run's by default: "In progress").
 */
export type RunLogRef = {
  serverId: string;
  runId: string;
  title: string;
  description?: string;
  words?: Record<RunLog["status"], string>;
};

/**
 * Any run's log in a dialog (T-116), opened from the row of what ran it (a
 * backup): its status, then its log, followed live while it runs. A failed run's
 * opens at its failure (failureStart), the failed task and its error in view,
 * rather than at the log's top. `run` null closes it; while it fades it still
 * shows the run it showed. Focus goes back to where it was when it opened.
 */
export function RunLogDialog({ teamId, run, onClose }: { teamId: string; run: RunLogRef | null; onClose(): void }) {
  const [last, setLast] = useState(run);
  if (run && run !== last) setLast(run);
  const shown = run ?? last;
  const log = useRunLog(teamId, shown?.serverId ?? "", shown?.runId ?? null, run !== null);
  const start = useMemo(() => (log?.status === "failed" ? failureStart(log.log) : undefined), [log]);

  return (
    <Dialog open={run !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-4xl" showCloseButton={false}>
        <DialogHeader>
          {/* On a phone the status goes under a title that fills the line. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <DialogTitle>{shown?.title}</DialogTitle>
            {log && <StatusPill status={(shown?.words ?? statusWords.run)[log.status]} />}
          </div>
          {shown?.description && <DialogDescription>{shown.description}</DialogDescription>}
        </DialogHeader>
        <LogPanel
          log={log?.log ?? ""}
          label={shown?.title ?? "Log"}
          start={start}
          empty={log ? "Waiting for output…" : "Loading the log…"}
          // As tall as the window allows: a failed task's error, PLAY RECAP and Zillsh's hint fit at 1440×900.
          className="max-h-[min(65vh,42rem)]"
        />
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" />}>Close</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";

interface ReportDialogProps {
  noteId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReported: () => void;
}

const ReportDialog = ({ noteId, open, onOpenChange, onReported }: ReportDialogProps) => {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // Same-tick guard: `disabled={submitting}` only applies after a re-render, so
  // a double click could otherwise send two report_note calls.
  const submittingRef = useRef(false);

  const handleOpenChange = (next: boolean) => {
    // Closing without reporting (Cancel, Esc, backdrop) discards the draft so
    // stale text does not reappear the next time the dialog opens.
    if (!next && !submittingRef.current) setReason("");
    onOpenChange(next);
  };

  const handleReport = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);

    try {
      const { error } = await supabase.rpc("report_note", {
        p_note_id: noteId,
        p_reason: reason.trim() || undefined,
      });

      if (error) {
        console.error("report_note RPC failed:", error);
        toast.error("Couldn't report this note. Please try again.");
        return;
      }

      setReason("");
      onReported();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Report this note as unkind?</DialogTitle>
          <DialogDescription>
            This will remove the note and help keep Kindling safe.
          </DialogDescription>
        </DialogHeader>
        <label htmlFor="report-reason" className="sr-only">
          Reason (optional)
        </label>
        <Textarea
          id="report-reason"
          placeholder="Reason (optional)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="resize-none"
          maxLength={300}
        />
        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleReport}
            disabled={submitting}
          >
            {submitting ? "Reporting…" : "Report"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ReportDialog;

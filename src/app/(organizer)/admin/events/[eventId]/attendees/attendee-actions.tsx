"use client";

import { useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { approveAttendee, rejectAttendee } from "./actions";
import { Button } from "@/components/ui/button";

export function AttendeeActions({
  eventId,
  attendeeId,
}: {
  eventId: string;
  attendeeId: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleApprove() {
    setError(null);
    startTransition(async () => {
      const result = await approveAttendee(eventId, attendeeId);
      if (result.status === "error") {
        setError(result.message ?? "Nie udało się zatwierdzić uczestnika.");
      } else if (result.notice) {
        // Wiersz znika z listy oczekujących, więc informacja jest w powiadomieniu.
        toast.info(result.notice);
      }
    });
  }

  function handleReject() {
    setError(null);
    startTransition(async () => {
      const result = await rejectAttendee(eventId, attendeeId);
      if (result.status === "error") {
        setError(result.message ?? "Nie udało się odrzucić uczestnika.");
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        <Button size="sm" onClick={handleApprove} disabled={isPending}>
          <Check aria-hidden="true" />
          Zatwierdź
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={handleReject}
          disabled={isPending}
        >
          <X aria-hidden="true" />
          Odrzuć
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

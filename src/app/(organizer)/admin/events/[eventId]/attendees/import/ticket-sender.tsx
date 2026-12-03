"use client";

import { useState } from "react";
import { Mail, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { sendTickets } from "../guest-actions";
import { StepCard } from "./step-card";

type Progress = { sent: number; failed: number; done: boolean; interrupted: boolean };

export function TicketSender({ eventId, queued }: { eventId: string; queued: number }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const running = progress !== null && !progress.done;

  async function handleSend() {
    let sent = 0;
    const failed: string[] = [];
    setProgress({ sent, failed: 0, done: false, interrupted: false });
    try {
      for (;;) {
        const batch = await sendTickets(eventId, failed);
        sent += batch.sent;
        failed.push(...batch.failed);
        const left = batch.remaining - failed.length;
        // Partia bez żadnego wysłanego maila: awaria dostawcy, nie ma sensu męczyć reszty listy.
        const finished = left <= 0 || batch.sent === 0;
        setProgress({ sent, failed: failed.length, done: finished, interrupted: left > 0 && finished });
        if (finished) return;
      }
    } catch {
      setProgress({ sent, failed: failed.length, done: true, interrupted: true });
    }
  }

  const total = progress ? Math.max(queued, progress.sent + progress.failed) : queued;
  const handled = progress ? progress.sent + progress.failed : 0;

  return (
    <StepCard
      step={2}
      icon={Mail}
      title="Wyślij bilety"
      aside={
        <span
          className={cn(
            "rounded-full px-3 py-1 text-sm font-medium",
            queued > 0 ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
          )}
        >
          Bilety do wysłania: <span className="font-bold tabular-nums">{queued}</span>
        </span>
      }
    >
      <p className="text-sm text-muted-foreground">
        {queued > 0
          ? "Każdy zaimportowany gość dostanie jeden mail z kodem QR na wejście i linkiem do swojego panelu."
          : "Nikt nie czeka na bilet. Gdy dodasz gości, pojawią się tutaj."}{" "}
        Treść maila zmienisz w Komunikatach (szablon „Zatwierdzenie rejestracji”). Osoby zapisane samodzielnie nie
        dostaną drugiego maila.
      </p>

      {progress && total > 0 && (
        <div
          role="progressbar"
          aria-label="Postęp wysyłki"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={handled}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width]",
              progress.failed || progress.interrupted ? "bg-destructive" : "bg-primary",
            )}
            style={{ width: `${Math.min(100, (handled / total) * 100)}%` }}
          />
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {progress ? (
          <p
            className={cn(
              "text-sm font-medium",
              progress.failed || progress.interrupted ? "text-destructive" : "text-emerald-700 dark:text-emerald-400",
            )}
            role="status"
          >
            Wysłano: {progress.sent}.
            {progress.failed > 0 && ` Nie udało się: ${progress.failed}.`}
            {progress.interrupted && " Wysyłka przerwana, kliknij ponownie, żeby wysłać resztę."}
            {progress.done && !progress.interrupted && !progress.failed && " Gotowe."}
          </p>
        ) : (
          <span className="text-xs text-muted-foreground">Nie zamykaj strony, dopóki wysyłka trwa.</span>
        )}
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button disabled={queued === 0 || running} className="shrink-0">
              <Send className="size-4" aria-hidden="true" />
              {running ? "Wysyłanie…" : "Wyślij bilety"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Wysłać bilety do {queued} osób?</AlertDialogTitle>
              <AlertDialogDescription>
                Maile wyjdą od razu do prawdziwych adresów i nie da się ich cofnąć. Nie zamykaj tej strony
                do końca wysyłki.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Anuluj</AlertDialogCancel>
              <AlertDialogAction onClick={handleSend}>Wyślij</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </StepCard>
  );
}

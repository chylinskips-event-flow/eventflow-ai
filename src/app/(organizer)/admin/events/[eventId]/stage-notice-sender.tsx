"use client";

import { useEffect, useRef, useState } from "react";
import { Mail, Send } from "lucide-react";
import type { PremiereKind } from "@/lib/event-stages";
import { shouldContinue, type StageNoticeSummary } from "@/lib/stage-notice-core";
import { pluralizePl } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { sendStageNoticeBatchAction, startStageNoticeAction } from "./stage-actions";

/** Najdłuższy dopisek (jak STAGE_NOTICE_NOTE_MAX po stronie serwera). */
const NOTE_MAX = 600;
const INTERRUPTED = "Wysyłka została przerwana. Część osób nie dostała maila, spróbuj dosłać za chwilę.";

export type NoticeProgress = { sent: number; failed: number; done: boolean; error: string | null };

export const attendeesLabel = (n: number) =>
  `${n} ${pluralizePl(n, ["zarejestrowanego uczestnika", "zarejestrowanych uczestników", "zarejestrowanych uczestników"])}`;

/**
 * Wysyłka partiami: start (granica kolejki i dopisek), potem kolejne partie po 10, aż kolejka się
 * skończy. Po końcu zostaje tylko błąd (jeśli był); liczby pokazuje odświeżony stan z serwera.
 */
export function useStageNoticeRun(eventId: string, kind: PremiereKind) {
  const [progress, setProgress] = useState<NoticeProgress | null>(null);
  const running = progress !== null && !progress.done;

  async function run(note: string | null): Promise<void> {
    let sent = 0;
    const failed: string[] = [];
    setProgress({ sent, failed: 0, done: false, error: null });
    try {
      const started = await startStageNoticeAction(eventId, kind, note);
      if (!started.ok) {
        setProgress({ sent, failed: 0, done: true, error: started.message });
        return;
      }
      for (;;) {
        const batch = await sendStageNoticeBatchAction(eventId, kind, failed);
        sent += batch.sent;
        failed.push(...batch.failed);
        if (batch.stopped) {
          setProgress({ sent, failed: failed.length, done: true, error: batch.stopped });
          return;
        }
        if (!shouldContinue(batch)) {
          const error = batch.remaining > 0 || failed.length > 0 ? INTERRUPTED : null;
          setProgress({ sent, failed: failed.length, done: true, error });
          return;
        }
        setProgress({ sent, failed: failed.length, done: false, error: null });
      }
    } catch {
      setProgress({ sent, failed: failed.length, done: true, error: INTERRUPTED });
    }
  }

  return { progress, running, error: progress?.done ? progress.error : null, run };
}

/** Pole w potwierdzeniu premiery: czy wysłać mail i z jakim dopiskiem. */
export function NoticeOptIn({
  kind,
  audience,
  checked,
  onCheckedChange,
  note,
  onNoteChange,
}: {
  kind: PremiereKind;
  audience: number;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  note: string;
  onNoteChange: (note: string) => void;
}) {
  const id = `stage-notice-${kind}`;
  return (
    <div className="flex w-full flex-col gap-2 rounded-lg border bg-muted/30 p-3">
      <div className="flex items-start gap-2.5">
        <Checkbox id={id} checked={checked} onCheckedChange={(v) => onCheckedChange(v === true)} className="mt-0.5" />
        <label htmlFor={id} className="text-sm">
          <span className="font-medium">Wyślij mail do {attendeesLabel(audience)}</span>
          <span className="block text-xs text-muted-foreground">
            {kind === "program"
              ? "Wiadomość „Program jest już dostępny” z osobistym linkiem do panelu."
              : "Wiadomość „Poznaj partnerów” z osobistym linkiem do panelu."}{" "}
            Każdy dostanie ją raz, także jeśli ukryjesz i ponownie pokażesz etap.
          </span>
        </label>
      </div>
      {checked && (
        <div className="flex flex-col gap-1 pl-7">
          <label htmlFor={`${id}-note`} className="text-xs font-medium text-muted-foreground">
            Dopisek od organizatora (opcjonalnie)
          </label>
          <Textarea
            id={`${id}-note`}
            value={note}
            maxLength={NOTE_MAX}
            rows={2}
            placeholder="Np. Szczególnie polecamy panel otwierający o 9:30."
            onChange={(e) => onNoteChange(e.target.value)}
          />
        </div>
      )}
    </div>
  );
}

/** Pasek postępu w trakcie wysyłki. Dostaje fokus, bo przycisk, który ją uruchomił, znika. */
export function NoticeProgressView({ progress, total }: { progress: NoticeProgress; total: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const handled = progress.sent + progress.failed;
  const max = Math.max(total, handled, 1);
  return (
    <div ref={ref} tabIndex={-1} className="flex w-full flex-col gap-1.5 outline-none" aria-live="polite">
      <div
        role="progressbar"
        aria-label="Postęp wysyłki maili"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={handled}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.min(100, (handled / max) * 100)}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">
        Wysyłanie… {progress.sent} {pluralizePl(progress.sent, ["mail", "maile", "maili"])}
        {progress.failed > 0 && `, nieudane: ${progress.failed}`}
      </p>
    </div>
  );
}

/** Stan maila przy widocznym etapie: wysłany, do dosłania albo jeszcze niewysłany. */
export function NoticeStatus({
  kind,
  notice,
  progress,
  error,
  busy,
  onSend,
}: {
  kind: PremiereKind;
  notice: StageNoticeSummary;
  progress: NoticeProgress | null;
  error: string | null;
  busy: boolean;
  onSend: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  if (progress && !progress.done) {
    return <NoticeProgressView progress={progress} total={notice.startedAt ? notice.remaining : notice.pendingNow} />;
  }

  // Do dosłania: kolejka ostatniego startu; przed pierwszym startem — wszyscy bez maila.
  const toSend = notice.startedAt ? notice.remaining : notice.pendingNow;
  const alert = error && (
    <p role="alert" className="w-full text-xs text-destructive">
      {error}
    </p>
  );

  if (toSend === 0) {
    if (notice.sent === 0) return alert || null;
    return (
      <>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Mail className="size-3.5" aria-hidden="true" />
          Mail o premierze wysłany do {notice.sent} {pluralizePl(notice.sent, ["osoby", "osób", "osób"])}.
        </p>
        {alert}
      </>
    );
  }

  if (confirm) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-live="polite">
        <span className="text-muted-foreground">
          {kind === "program" ? "Mail „Program jest już dostępny”" : "Mail „Poznaj partnerów”"} trafi do{" "}
          {attendeesLabel(toSend)}.
        </span>
        <Button
          type="button"
          size="sm"
          className="min-h-11"
          disabled={busy}
          autoFocus
          onClick={() => {
            setConfirm(false);
            onSend();
          }}
        >
          <Send aria-hidden="true" /> Wyślij
        </Button>
        <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={() => setConfirm(false)}>
          Anuluj
        </Button>
      </div>
    );
  }

  return (
    <>
      <Button type="button" size="sm" variant="outline" className="min-h-11 w-fit" disabled={busy} onClick={() => setConfirm(true)}>
        <Mail aria-hidden="true" />{" "}
        {notice.startedAt ? `Doślij mail do pozostałych (${toSend})` : `Powiadom uczestników mailem (${toSend})`}
      </Button>
      {alert}
    </>
  );
}

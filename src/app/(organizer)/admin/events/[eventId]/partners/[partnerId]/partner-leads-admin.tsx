"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Check, Magnet, MessageCircleQuestion, ScrollText } from "lucide-react";
import type { LeadAuditEntry, PartnerQuestion } from "@/lib/partner-leads";
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ACTOR_LABELS,
  QUESTION_KIND_LABELS,
  QUESTION_STATUS,
} from "@/lib/partner-leads-core";
import { formatDateTime, pluralizePl } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyList, SectionIntro } from "@/components/admin-section";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { reviewPartnerQuestion } from "./actions";

/** #10 Faza B — akceptacja pytań przy stoisku + dziennik dostępu do leadów. */
export function PartnerLeadsAdmin({
  eventId,
  partnerId,
  questions,
  leadCount,
  audit,
  timezone,
}: {
  eventId: string;
  partnerId: string;
  questions: PartnerQuestion[];
  leadCount: number;
  audit: LeadAuditEntry[];
  timezone: string | null;
}) {
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4">
        <h2 className="text-base font-semibold">Pytania przy stoisku</h2>
        <SectionIntro className="-mt-2">
          Partner pyta odwiedzających o potrzeby. Uczestnik odpowiada dobrowolnie i tylko z osobną zgodą na
          przekazanie danych partnerowi. Pytanie pojawi się przy stoisku dopiero po Twojej akceptacji.
        </SectionIntro>
        <div className="flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-xs sm:p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Magnet className="size-5" aria-hidden="true" />
          </span>
          <p className="text-sm text-muted-foreground">
            Kontakty przekazane partnerowi: <strong className="text-lg text-foreground tabular-nums">{leadCount}</strong>
            <span className="block text-xs">Dane widzi tylko partner.</span>
          </p>
        </div>
        {questions.length === 0 ? (
          <EmptyList icon={MessageCircleQuestion} title="Partner nie dodał pytań." />
        ) : (
          <ul className="flex flex-col gap-2">
            {questions.map((q) => (
              <QuestionReviewRow key={q.id} eventId={eventId} partnerId={partnerId} question={q} />
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">Dziennik: zgody i dostęp do kontaktów</h2>
        <SectionIntro className="-mt-1">
          Ostatnie {audit.length} {pluralizePl(audit.length, ["wpis", "wpisy", "wpisów"])}. Wpisów nie da się edytować ani usunąć.
        </SectionIntro>
        {audit.length === 0 ? (
          <EmptyList icon={ScrollText} title="Brak wpisów." />
        ) : (
          <ul className="flex flex-col divide-y rounded-2xl border bg-card px-3 text-sm shadow-xs sm:px-4">
            {audit.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2.5">
                <span>
                  <span className="text-muted-foreground">{AUDIT_ACTOR_LABELS[a.actor_type] ?? a.actor_type}:</span>{" "}
                  {AUDIT_ACTION_LABELS[a.action] ?? a.action}
                  {typeof a.metadata.count === "number" && ` (${a.metadata.count})`}
                  {typeof a.metadata.prompt === "string" && <span className="text-muted-foreground"> — „{a.metadata.prompt}”</span>}
                </span>
                <time className="text-xs text-muted-foreground tabular-nums">{formatDateTime(a.created_at, timezone)}</time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function QuestionReviewRow({ eventId, partnerId, question }: { eventId: string; partnerId: string; question: PartnerQuestion }) {
  const [isPending, startTransition] = useTransition();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const s = QUESTION_STATUS[question.status];

  const run = (decision: "approved" | "rejected") =>
    startTransition(async () => {
      const res = await reviewPartnerQuestion(eventId, partnerId, question.id, decision, note, question.status, question.updated_at);
      if (res.status === "error") toast.error(res.message ?? "Coś poszło nie tak.");
      else {
        if (res.message) toast.success(res.message);
        setRejecting(false);
        setNote("");
      }
    });

  return (
    <li className={cn("flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-xs sm:p-4", question.status === "pending" && "border-amber-300 dark:border-amber-900")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{question.prompt}</p>
          <p className="text-xs text-muted-foreground">{QUESTION_KIND_LABELS[question.kind]}</p>
          {question.kind === "single_choice" && question.options.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Odpowiedzi do wyboru">
              {question.options.map((o) => (
                <li key={o.id} className="rounded-full border px-2.5 py-0.5 text-xs">{o.label}</li>
              ))}
            </ul>
          )}
          {question.status === "rejected" && question.review_note && (
            <p className="mt-1 text-xs text-muted-foreground">Uwaga: {question.review_note}</p>
          )}
        </div>
        <Badge variant={s.variant}>{s.label}</Badge>
      </div>
      {rejecting ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Uwaga dla partnera (opcjonalnie)"
            maxLength={1000}
            className="sm:flex-1"
          />
          <div className="flex gap-1">
            <Button size="sm" variant="destructive" disabled={isPending} onClick={() => run("rejected")}>
              Odrzuć
            </Button>
            <Button size="sm" variant="ghost" disabled={isPending} onClick={() => setRejecting(false)}>
              Anuluj
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1">
          {question.status !== "approved" && (
            <Button size="sm" disabled={isPending} onClick={() => run("approved")}>
              <Check aria-hidden="true" />
              Akceptuj
            </Button>
          )}
          {question.status !== "rejected" && (
            <Button size="sm" variant="ghost" disabled={isPending} onClick={() => setRejecting(true)}>
              {question.status === "approved" ? "Wycofaj" : "Odrzuć"}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

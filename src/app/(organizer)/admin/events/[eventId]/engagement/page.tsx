import Link from "next/link";
import { PageShell } from "@/components/page-shell";
import { notFound } from "next/navigation";
import { BarChart3, CalendarDays, ChevronRight, MessageCircleQuestion, Star } from "lucide-react";
import { getOwnEvent } from "@/lib/events";
import { featureGate } from "@/lib/entitlements";
import { getEventSessions } from "@/lib/sessions";
import { getEventEngagementSummary } from "@/lib/engagement";
import { formatDay, formatTimeRange, pluralizePl } from "@/lib/format";
import { FeatureLockedPage } from "@/components/upgrade-notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyList, StatTile } from "@/components/admin-section";

export default async function EngagementPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) notFound();
  const gate = await featureGate(event.organization_id, "live_qa");
  if (!gate.ok) return <FeatureLockedPage title="Q&A i ankiety" message={gate.message} />;

  const [sessions, summary] = await Promise.all([
    getEventSessions(eventId),
    getEventEngagementSummary(eventId),
  ]);

  const totals = [...summary.values()].reduce(
    (acc, x) => ({
      questions: acc.questions + x.visible_questions,
      ratings: acc.ratings + x.ratings,
      ratingSum: acc.ratingSum + (x.avg_rating ?? 0) * x.ratings,
      openPolls: acc.openPolls + x.open_polls,
    }),
    { questions: 0, ratings: 0, ratingSum: 0, openPolls: 0 },
  );
  const avgRating = totals.ratings > 0 ? (totals.ratingSum / totals.ratings).toFixed(1) : "—";

  return (
    <PageShell
      icon={MessageCircleQuestion}
      title="Q&A i ankiety"
      description="Pytania uczestników, ankiety na żywo i oceny — osobno dla każdej sesji agendy. Uczestnicy znajdą je po kliknięciu sesji w agendzie."
    >
      {sessions.length === 0 ? (
        <EmptyList
          icon={CalendarDays}
          title="Dodaj sesje w zakładce Agenda — Q&A działa dla każdej z nich."
          text="Każda sesja dostaje własne pytania, ankiety i oceny oraz ekran rzutnika."
        >
          <Button asChild variant="outline" size="sm">
            <Link href={`/admin/events/${eventId}/sessions`}>Przejdź do Agendy</Link>
          </Button>
        </EmptyList>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile icon={CalendarDays} label="Sesje" value={sessions.length} />
            <StatTile icon={MessageCircleQuestion} label="Pytania" value={totals.questions} />
            <StatTile
              icon={Star}
              label="Średnia ocena"
              value={avgRating}
              hint={`${totals.ratings} ${pluralizePl(totals.ratings, ["ocena", "oceny", "ocen"])}`}
            />
            <StatTile icon={BarChart3} label="Ankiety" value={totals.openPolls} hint="otwarte teraz" />
          </div>

          <ul className="flex flex-col divide-y overflow-hidden rounded-2xl border bg-card shadow-xs">
            {sessions.map((s) => {
              const sum = summary.get(s.id);
              const time = formatTimeRange(s.starts_at, s.ends_at, event.timezone);
              const questions = sum?.visible_questions ?? 0;
              return (
                <li key={s.id}>
                  <Link
                    href={`/admin/events/${eventId}/engagement/${s.id}`}
                    className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none sm:gap-4 sm:px-5"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="font-medium leading-snug">{s.title}</span>
                      <span className="text-xs text-muted-foreground">
                        {s.starts_at ? `${formatDay(s.starts_at, event.timezone)}${time ? `, ${time}` : ""}` : "Bez daty"}
                        {s.room ? ` · ${s.room}` : ""}
                      </span>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${
                            questions > 0 ? "bg-primary/10 font-medium text-primary" : "bg-muted text-muted-foreground"
                          }`}
                        >
                          <MessageCircleQuestion className="size-3.5" aria-hidden="true" />
                          {questions} {pluralizePl(questions, ["pytanie", "pytania", "pytań"])}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                          <Star
                            className={`size-3.5 ${sum?.avg_rating != null ? "fill-yellow-400 text-yellow-400" : ""}`}
                            aria-hidden="true"
                          />
                          {sum?.avg_rating != null ? `${sum.avg_rating.toFixed(1)} (${sum.ratings})` : "brak ocen"}
                        </span>
                        {(sum?.open_polls ?? 0) > 0 && (
                          <Badge variant="success" className="gap-1">
                            <BarChart3 className="size-3" />
                            ankieta otwarta
                          </Badge>
                        )}
                      </div>
                    </div>
                    <ChevronRight
                      className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </PageShell>
  );
}

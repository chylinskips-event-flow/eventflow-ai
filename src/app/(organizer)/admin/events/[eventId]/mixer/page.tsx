import { notFound } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import Link from "next/link";
import { ChevronRight, Clock, LayoutGrid, Network, Plus, Repeat } from "lucide-react";
import { getOwnEvent } from "@/lib/events";
import { getMixers } from "@/lib/mixer/getters";
import { Button } from "@/components/ui/button";
import { EmptyList } from "@/components/admin-section";
import { pluralizePl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CreateMixerDialog } from "./create-mixer-dialog";
import { featureGate } from "@/lib/entitlements";
import { FeatureLockedPage } from "@/components/upgrade-notice";

const STATUS_LABEL: Record<string, string> = {
  draft:     "Szkic",
  generated: "Wygenerowany",
  locked:    "Zablokowany",
  running:   "Aktywny",
  finished:  "Zakończony",
};

const STATUS_TONE: Record<string, { pill: string; dot: string }> = {
  draft:     { pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" },
  generated: { pill: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300", dot: "bg-indigo-500" },
  locked:    { pill: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300", dot: "bg-emerald-500" },
  running:   { pill: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300", dot: "bg-amber-500 animate-pulse" },
  finished:  { pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" },
};

export default async function MixerListPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const [event, mixers] = await Promise.all([
    getOwnEvent(eventId),
    getMixers(eventId),
  ]);

  if (!event) notFound();

  const gate = await featureGate(event.organization_id, "business_mixer");
  if (!gate.ok) return <FeatureLockedPage title="Business Mixer" message={gate.message} />;

  return (
    <PageShell
      icon={Network}
      title="Business Mixer"
      description="Automatyczny przydział uczestników do stolików, tak by poznali jak najwięcej nowych osób."
      actions={
        <CreateMixerDialog
          eventId={eventId}
          trigger={
            <Button>
              <Plus className="size-4" aria-hidden="true" />
              Nowy mixer
            </Button>
          }
        />
      }
    >
      {mixers.length === 0 ? (
        <EmptyList
          icon={Network}
          title="Nie masz jeszcze żadnego mixera."
          text="Dodaj uczestników, ustaw liczbę stolików i rund. Plan rozsadzenia wygeneruje się sam, tak by każdy poznał jak najwięcej nowych osób."
        >
          <CreateMixerDialog
            eventId={eventId}
            trigger={<Button variant="outline">Utwórz pierwszy mixer</Button>}
          />
        </EmptyList>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {mixers.map((mixer) => {
            const tone = STATUS_TONE[mixer.status] ?? STATUS_TONE.draft;
            return (
              <Link
                key={mixer.id}
                href={`/admin/events/${eventId}/mixer/${mixer.id}`}
                className="group flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
                    <Network className="size-5" />
                  </span>
                  <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", tone.pill)}>
                    <span className={cn("size-1.5 rounded-full", tone.dot)} aria-hidden="true" />
                    {STATUS_LABEL[mixer.status] ?? mixer.status}
                  </span>
                </div>
                <p className="font-semibold leading-snug">{mixer.name}</p>
                <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Repeat className="size-3.5" aria-hidden="true" />
                    {mixer.rounds_count} {pluralizePl(mixer.rounds_count, ["runda", "rundy", "rund"])}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <LayoutGrid className="size-3.5" aria-hidden="true" />
                    {mixer.table_count} {pluralizePl(mixer.table_count, ["stolik", "stoliki", "stolików"])}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5" aria-hidden="true" />
                    {mixer.round_minutes} min / runda
                  </span>
                  <ChevronRight className="ml-auto size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </PageShell>
  );
}

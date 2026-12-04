import { notFound } from "next/navigation";
import { PageShell } from "@/components/page-shell";
import { getOwnEvent } from "@/lib/events";
import { getEventPartners } from "@/lib/partners";
import { createAdminClient } from "@/lib/supabase/admin";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { EmptyList, StatTile } from "@/components/admin-section";
import { QuestFormDialog, type QuestForEdit } from "./quest-form-dialog";
import { QuestCard } from "./quest-card";
import { SeedQuestsButton } from "./seed-button";
import { featureGate } from "@/lib/entitlements";
import { FeatureLockedPage } from "@/components/upgrade-notice";
import { AlertTriangle, Info, Plus, Store, Target, Trophy } from "lucide-react";
import { pluralizePl } from "@/lib/format";
import { partnersWithoutBoothQuest } from "@/lib/booth-visit";

export default async function QuestsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const [event, partners] = await Promise.all([
    getOwnEvent(eventId),
    getEventPartners(eventId),
  ]);

  if (!event) notFound();

  const gate = await featureGate(event.organization_id, "gamification");
  if (!gate.ok) return <FeatureLockedPage title="Grywalizacja" message={gate.message} />;

  // Po getOwnEvent — service_role (questy nie mają polityki dla organizatora).
  const supabase = createAdminClient();
  const { data: rawQuests } = await supabase
    .from("quests")
    .select("id, type, title, description, points_value, partner_id, target_value, is_active, config")
    .eq("event_id", eventId)
    .order("created_at", { ascending: true });

  const quests: QuestForEdit[] = (rawQuests ?? []).map((q) => ({
    id: q.id as string,
    type: q.type as string,
    title: q.title as string,
    description: q.description as string | null,
    points_value: q.points_value as number | null,
    partner_id: q.partner_id as string | null,
    target_value: q.target_value as number | null,
    is_active: q.is_active as boolean,
    config: q.config as QuestForEdit["config"],
  }));

  const partnerMap = new Map(partners.map((p) => [p.id, p.name]));
  const withoutQuest = partnersWithoutBoothQuest(partners, quests);

  const activeQuests = quests.filter((q) => q.is_active);
  const pointsAvailable = activeQuests.reduce((sum, q) => sum + (q.points_value ?? 0), 0);
  const boothQuests = quests.filter((q) => q.partner_id).length;

  return (
    <PageShell
      icon={Target}
      title="Grywalizacja"
      description="Zadania dla uczestników — punkty, poziomy, grywalizacja."
      actions={
        <QuestFormDialog
          eventId={eventId}
          partners={partners}
          trigger={
            <Button>
              <Plus className="size-4" aria-hidden="true" />
              Dodaj quest
            </Button>
          }
        />
      }
    >
      {!event.gamification_enabled && (
        <div
          role="note"
          className="flex flex-wrap items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1 basis-56">
            Grywalizacja jest wyłączona dla tego wydarzenia. Włącz ją w Ustawieniach, aby questy były widoczne dla uczestników.
          </p>
          <Button asChild size="sm" variant="outline" className="shrink-0 bg-card max-sm:ml-7">
            <Link href={`/admin/events/${eventId}/settings`}>Ustawienia</Link>
          </Button>
        </div>
      )}

      {quests.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <StatTile icon={Target} label="Aktywne questy" value={`${activeQuests.length} z ${quests.length}`} />
          <StatTile icon={Trophy} label="Punkty do zdobycia" value={`${pointsAvailable} pkt`} />
          <StatTile icon={Store} label="Questy przy stoiskach" value={boothQuests} />
        </div>
      )}

      {withoutQuest.length > 0 && (
        <div role="note" className="flex items-start gap-3 rounded-2xl border border-dashed bg-card p-4 text-sm">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Info className="size-4" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <p>
              Dla stoiska partnera brak questa — dodaj quest typu „Odwiedziny stoiska (skan QR)”, żeby uczestnicy
              dostawali punkty.
            </p>
            <p className="text-muted-foreground">
              {pluralizePl(withoutQuest.length, ["Partner", "Partnerzy", "Partnerzy"])} bez questa:{" "}
              {withoutQuest.map((p) => p.name).join(", ")}
            </p>
          </div>
        </div>
      )}

      {quests.length === 0 ? (
        <EmptyList
          icon={Target}
          title="Nie masz jeszcze żadnych questów."
          text="Zacznij od gotowego zestawu (odwiedziny stoisk, networking, profil) i dopasuj punkty — albo dodaj własny quest."
        >
          <SeedQuestsButton eventId={eventId} />
        </EmptyList>
      ) : (
        <div className="flex flex-col gap-2">
          {quests.map((quest) => (
            <QuestCard
              key={quest.id}
              eventId={eventId}
              quest={quest}
              partners={partners}
              partnerName={quest.partner_id ? (partnerMap.get(quest.partner_id) ?? null) : null}
            />
          ))}
        </div>
      )}
    </PageShell>
  );
}

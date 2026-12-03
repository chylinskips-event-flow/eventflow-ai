import { notFound } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, Gift, PackageCheck, PackageX, Plus } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { Button } from "@/components/ui/button";
import { EmptyList, StatTile } from "@/components/admin-section";
import { RewardFormDialog, type RewardForEdit } from "./reward-form-dialog";
import { RewardCard } from "./reward-card";
import { RedeemSection } from "./redeem-section";
import { featureGate } from "@/lib/entitlements";
import { FeatureLockedPage } from "@/components/upgrade-notice";

export default async function RewardsPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) notFound();

  const gate = await featureGate(event.organization_id, "gamification_rewards");
  if (!gate.ok) return <FeatureLockedPage title="Nagrody" message={gate.message} />;

  const supabase = createAdminClient();

  const [
    { data: rawRewards },
    { data: rawRedemptions },
    { data: rawAttendees },
  ] = await Promise.all([
    supabase
      .from("rewards")
      .select("id, name, description, points_required, stock, image_url, badge_label")
      .eq("event_id", eventId)
      .order("points_required", { ascending: true }),
    supabase
      .from("reward_redemptions")
      .select("reward_id, attendee_id")
      .in(
        "reward_id",
        // placeholder — pobrany poniżej po rewards
        ["00000000-0000-0000-0000-000000000000"],
      ),
    supabase
      .from("attendees")
      .select("id, first_name, last_name, company, points")
      .eq("event_id", eventId)
      .eq("status", "approved")
      .order("last_name", { ascending: true }),
  ]);

  const rewards: RewardForEdit[] = (rawRewards ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    description: r.description as string | null,
    points_required: r.points_required as number,
    stock: r.stock as number | null,
    image_url: (r.image_url as string | null) ?? null,
    badge_label: (r.badge_label as string | null) ?? null,
  }));

  // Pobierz redempcje dla rzeczywistych ID nagród
  const rewardIds = rewards.map((r) => r.id);
  const { data: redemptionsData } = rewardIds.length > 0
    ? await supabase
        .from("reward_redemptions")
        .select("reward_id, attendee_id")
        .in("reward_id", rewardIds)
    : { data: [] };
  void rawRedemptions; // unused placeholder

  const redemptions = (redemptionsData ?? []) as { reward_id: string; attendee_id: string }[];

  const redemptionCountMap: Record<string, number> = {};
  for (const r of redemptions) {
    redemptionCountMap[r.reward_id] = (redemptionCountMap[r.reward_id] ?? 0) + 1;
  }

  const attendees = (rawAttendees ?? []) as {
    id: string;
    first_name: string | null;
    last_name: string | null;
    company: string | null;
    points: number;
  }[];

  const lowStock = rewards.filter((r) => r.stock !== null && r.stock <= 3).length;

  return (
    <PageShell
      icon={Gift}
      title="Nagrody"
      description="Nagrody, które uczestnicy odbierają za zebrane punkty."
      actions={
        <RewardFormDialog
          eventId={eventId}
          trigger={
            <Button>
              <Plus className="size-4" aria-hidden="true" />
              Dodaj nagrodę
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
            Grywalizacja wyłączona — nagrody nie są widoczne dla uczestników. Włącz ją w Ustawieniach wydarzenia.
          </p>
          <Button asChild size="sm" variant="outline" className="shrink-0 bg-card max-sm:ml-7">
            <Link href={`/admin/events/${eventId}/settings`}>Ustawienia</Link>
          </Button>
        </div>
      )}

      {rewards.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <StatTile icon={Gift} label="Nagrody w katalogu" value={rewards.length} />
          <StatTile icon={PackageCheck} label="Wydane nagrody" value={redemptions.length} />
          <StatTile icon={PackageX} label="Kończą się" value={lowStock} hint="3 szt. lub mniej" />
        </div>
      )}

      {rewards.length === 0 ? (
        <EmptyList
          icon={Gift}
          title="Nie zdefiniowano jeszcze żadnych nagród."
          text="Dodaj nagrody z progiem punktowym — uczestnicy zobaczą je w swoim panelu, a Ty wydasz je tutaj albo skanując kod QR."
        />
      ) : (
        <div className="flex flex-col gap-2">
          {rewards.map((r) => (
            <RewardCard
              key={r.id}
              eventId={eventId}
              reward={r}
              redemptionCount={redemptionCountMap[r.id] ?? 0}
            />
          ))}
        </div>
      )}

      {rewards.length > 0 && attendees.length > 0 && (
        <RedeemSection
          eventId={eventId}
          rewards={rewards}
          attendees={attendees}
          existingRedemptions={redemptions}
        />
      )}
    </PageShell>
  );
}

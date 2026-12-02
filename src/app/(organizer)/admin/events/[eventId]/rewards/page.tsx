import { notFound } from "next/navigation";
import { Gift } from "lucide-react";
import { PageShell } from "@/components/page-shell";
import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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

  return (
    <PageShell
      icon={Gift}
      title="Nagrody"
      description={
        <>
          Nagrody, które uczestnicy odbierają za zebrane punkty.
          {!event.gamification_enabled && (
            <span className="mt-2 block font-medium text-yellow-700 dark:text-yellow-400">
              Grywalizacja wyłączona — nagrody nie są widoczne dla uczestników.
            </span>
          )}
        </>
      }
      actions={
        <RewardFormDialog
          eventId={eventId}
          trigger={<Button>Dodaj nagrodę</Button>}
        />
      }
    >

      {rewards.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            Nie zdefiniowano jeszcze żadnych nagród.
          </CardContent>
        </Card>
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

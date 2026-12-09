import { createAdminClient } from "@/lib/supabase/admin";
import { parseSetupProfile, type SetupProfile } from "@/lib/setup-profile";

export type PlanExtras = {
  profile: SetupProfile | null;
  quests: number;
  rewards: number;
  mixers: number;
  meals: number;
  accessLevels: number;
};

/**
 * Dane planu przygotowań z kreatora: profil i liczniki modułów (grywalizacja, Business Mixer,
 * posiłki, strefy). Liczniki potrzebne też w kreatorze (podpowiedzi odpowiedzi), więc liczone zawsze.
 */
export async function getPlanExtras(eventId: string, setupProfile: unknown): Promise<PlanExtras> {
  const db = createAdminClient();
  const count = (table: "quests" | "rewards" | "mixers" | "event_meals" | "event_access_levels") =>
    db
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .then((r) => r.count ?? 0);
  const [quests, rewards, mixers, meals, accessLevels] = await Promise.all([
    count("quests"),
    count("rewards"),
    count("mixers"),
    count("event_meals"),
    count("event_access_levels"),
  ]);
  return { profile: parseSetupProfile(setupProfile), quests, rewards, mixers, meals, accessLevels };
}

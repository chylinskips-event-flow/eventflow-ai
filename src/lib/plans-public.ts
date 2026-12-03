import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";

// Pakiety do pokazania na cenniku i w panelu: aktywne plany z bazy wraz z ceną.
// Tabela plans ma RLS deny-all — odczyt serwerowy przez service_role; dane są publiczne
// (nazwy, ceny, funkcje i limity pakietów).

export type PublicPlan = {
  key: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  features: Record<string, boolean> | null;
  limits: Record<string, number | null> | null;
  price_net_per_event: number | null;
  currency: string | null;
};

export const getPublicPlans = cache(async (): Promise<PublicPlan[]> => {
  const { data, error } = await createAdminClient()
    .from("plans")
    .select("key, name, sort_order, is_active, features, limits, price_net_per_event, currency")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) {
    console.error("[plans] read failed:", error.message);
    return [];
  }
  return (data ?? []) as PublicPlan[];
});

/** Aktywny pakiet o tym kluczu albo null (np. klucz z adresu `?plan=` — dane od użytkownika). */
export async function findPublicPlan(key: unknown): Promise<PublicPlan | null> {
  if (typeof key !== "string" || !/^[a-z0-9_-]{1,40}$/.test(key)) return null;
  const plans = await getPublicPlans();
  return plans.find((p) => p.key === key) ?? null;
}

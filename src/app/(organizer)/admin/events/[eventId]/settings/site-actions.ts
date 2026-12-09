"use server";

import { revalidatePath } from "next/cache";
import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseExternalSiteUrl } from "@/lib/external-site";

export type SiteFormState = { status: "idle" } | { status: "success"; message: string } | { status: "error"; message: string };

/** Własna strona wydarzenia: włączenie z adresem albo wyłączenie (strona w Eventro jako główna). */
export async function saveExternalSite(eventId: string, _prev: SiteFormState, formData: FormData): Promise<SiteFormState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Brak dostępu do wydarzenia." };

  const enabled = formData.get("own_site") === "on";
  let url: string | null = null;
  if (enabled) {
    const parsed = parseExternalSiteUrl(formData.get("external_site_url"));
    if (!parsed.ok) return { status: "error", message: parsed.message };
    if (!parsed.url) return { status: "error", message: "Podaj adres swojej strony wydarzenia." };
    url = parsed.url;
  }

  const { error } = await createAdminClient()
    .from("events")
    .update({ external_site_url: url, updated_at: new Date().toISOString() })
    .eq("id", event.id);
  if (error) {
    console.error("[site] save failed", JSON.stringify({ code: error.code, message: error.message }));
    return { status: "error", message: "Nie udało się zapisać. Spróbuj ponownie." };
  }
  revalidatePath(`/admin/events/${event.id}`, "layout");
  return {
    status: "success",
    message: url ? "Zapisano: masz własną stronę wydarzenia." : "Zapisano: główną stroną wydarzenia jest strona w Eventro.",
  };
}

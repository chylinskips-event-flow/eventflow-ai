"use server";

import { revalidatePath } from "next/cache";
import { invalidatePublicEvent } from "@/lib/public-event-tags";
import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { parsePageStyle, validatePageStyle } from "@/lib/event-page-style";

/** Zapis stylu strony wydarzenia (Branding → Styl strony). */
export async function updatePageStyle(eventId: string, raw: unknown): Promise<{ ok: boolean; error?: string }> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu do wydarzenia." };
  const error = validatePageStyle(raw);
  if (error) return { ok: false, error };

  const style = parsePageStyle(raw);
  const { error: dbError } = await createAdminClient()
    .from("events")
    .update({ page_style: style, updated_at: new Date().toISOString() })
    .eq("id", eventId);
  if (dbError) {
    console.error("[page-style] update failed:", dbError.message);
    return { ok: false, error: "Nie udało się zapisać stylu strony." };
  }

  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/settings`);
  revalidatePath(`/e/${event.slug}`, "layout");
  return { ok: true };
}

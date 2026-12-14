"use server";

import { revalidatePath } from "next/cache";
import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PremiereKind } from "@/lib/event-stages";

export type StageVisibilityResult = { ok: true } | { ok: false; message: string };

/**
 * Premiera etapu: pokazanie uczestnikom programu albo partnerów (zamknięcie etapu) albo ponowne
 * ukrycie. Pierwsze pokazanie zapisuje datę premiery.
 */
export async function setStageVisibility(
  eventId: string,
  kind: PremiereKind,
  visible: boolean,
): Promise<StageVisibilityResult> {
  if (kind !== "program" && kind !== "partners") return { ok: false, message: "Nieznany etap." };
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, message: "Brak dostępu do wydarzenia." };

  const now = new Date().toISOString();
  const update =
    kind === "program"
      ? { program_hidden: !visible, ...(visible && !event.program_released_at ? { program_released_at: now } : {}) }
      : { partners_hidden: !visible, ...(visible && !event.partners_released_at ? { partners_released_at: now } : {}) };

  const { error } = await createAdminClient()
    .from("events")
    .update({ ...update, updated_at: now })
    .eq("id", event.id);
  if (error) {
    console.error("[stages] visibility update failed", JSON.stringify({ code: error.code }));
    return { ok: false, message: "Nie udało się zapisać. Spróbuj ponownie." };
  }
  revalidatePath(`/admin/events/${event.id}`, "layout");
  revalidatePath(`/e/${event.slug}`, "layout");
  revalidatePath(`/embed/${event.slug}`, "layout");
  return { ok: true };
}

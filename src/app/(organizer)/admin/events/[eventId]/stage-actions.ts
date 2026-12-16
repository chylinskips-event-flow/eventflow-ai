"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { invalidatePublicEvent } from "@/lib/public-event-tags";
import { getOrigin } from "@/lib/request-origin";
import { sendStageNoticeBatch, stageNoticeBlocker, startStageNotice, type StageNoticeBatchResult } from "@/lib/stage-notice";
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
  invalidatePublicEvent(event.id);
  revalidatePath(`/admin/events/${event.id}`, "layout");
  revalidatePath(`/e/${event.slug}`, "layout");
  revalidatePath(`/embed/${event.slug}`, "layout");
  return { ok: true };
}

export type StageNoticeStartResult = { ok: true } | { ok: false; message: string };

const isKind = (kind: unknown): kind is PremiereKind => kind === "program" || kind === "partners";

/**
 * Start maila do uczestników o premierze etapu (albo dosłanie do pozostałych). Tylko gdy treść
 * jest już widoczna — mail prowadzi do panelu, w którym ją zobaczą.
 */
export async function startStageNoticeAction(
  eventId: string,
  kind: PremiereKind,
  note: string | null,
): Promise<StageNoticeStartResult> {
  if (!isKind(kind)) return { ok: false, message: "Nieznany etap." };
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, message: "Brak dostępu do wydarzenia." };
  const blocker = stageNoticeBlocker(event, kind);
  if (blocker) return { ok: false, message: blocker };
  if (!(await startStageNotice(event, kind, typeof note === "string" ? note : null))) {
    return { ok: false, message: "Nie udało się rozpocząć wysyłki. Spróbuj ponownie." };
  }
  return { ok: true };
}

/** Jedna partia maili premiery (klient wywołuje kolejne, aż kolejka się skończy). */
export async function sendStageNoticeBatchAction(
  eventId: string,
  kind: PremiereKind,
  skipIds: string[],
): Promise<StageNoticeBatchResult> {
  if (!isKind(kind)) throw new Error("Nieznany etap");
  const event = await getOwnEvent(eventId);
  if (!event) throw new Error("Brak dostępu");
  const skip = Array.isArray(skipIds) ? skipIds.filter((id) => typeof id === "string").slice(0, 5000) : [];
  return sendStageNoticeBatch(event, kind, getOrigin(await headers()), skip);
}

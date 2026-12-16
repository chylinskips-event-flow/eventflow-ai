"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { getAttendeeByContactCode } from "@/lib/contact-requests";
import { getOrigin } from "@/lib/request-origin";
import { buildEventInternalPath } from "@/lib/event-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkNetworkingQuestProgress } from "@/lib/gamification";
import { planQrConnect, type PairContactRow } from "@/lib/contact-connect";
import { isTransientDbError, TRANSIENT_MESSAGE } from "@/lib/db-errors";

export type ConnectActionState = {
  status: "error";
  message: string;
  /** Chwilowy problem z bazą — warto spróbować ponownie za chwilę. */
  retryable?: boolean;
};

/**
 * Nawiązanie kontaktu przez zeskanowany kod QR.
 *
 * Skan QR = fizyczna, obustronna obecność, więc kontakt powstaje OD RAZU jako
 * 'accepted' (nie 'pending' jak zdalna prośba z aplikacji).
 *
 * declined → accepted: skan NADPISUJE wcześniejszą odmowę. Obie osoby stoją
 * naprzeciw siebie i świadomie skanują — to silniejsza, świeższa zgoda niż
 * wcześniejsza zdalna odmowa. Granica jest CELOWA i dotyczy WYŁĄCZNIE tej
 * trasy: sendContactRequest (prośba z aplikacji) przy 'declined' zachowuje
 * dotychczasowe zachowanie i odmowy nie nadpisuje.
 *
 * BEZPIECZEŃSTWO: tożsamość skanującego WYŁĄCZNIE z getCurrentAttendee(slug)
 * (cookie). Z URL przychodzi tylko `code` — właściciel kodu ustalany
 * server-side, nigdy attendee_id z klienta.
 */
export async function connectViaCode(
  slug: string,
  code: string,
): Promise<ConnectActionState> {
  try {
    return await connectViaCodeImpl(slug, code);
  } catch (e) {
    // Chwilowy błąd bazy (sesja, właściciel kodu) ≠ „Sesja wygasła” / „Nieprawidłowy kod”.
    // Wszystko inne — w tym redirect() po sukcesie — leci dalej.
    if (!isTransientDbError(e)) throw e;
    console.error(`[connect] ${e.message}`);
    return { status: "error", message: TRANSIENT_MESSAGE, retryable: true };
  }
}

async function connectViaCodeImpl(
  slug: string,
  code: string,
): Promise<ConnectActionState> {
  const scanner = await getCurrentAttendee(slug);
  if (!scanner) {
    return {
      status: "error",
      message: "Sesja wygasła. Wejdź ponownie przez swój link wejściowy.",
    };
  }

  const owner = await getAttendeeByContactCode(code, scanner.event_id);
  if (!owner) {
    return { status: "error", message: "Nieprawidłowy kod." };
  }

  if (owner.id === scanner.id) {
    return { status: "error", message: "To Twój kod." };
  }

  const supabase = createAdminClient();

  // Istniejące wiersze w OBU kierunkach (skaner→owner i owner→skaner) —
  // UNIQUE jest kierunkowy, więc para może mieć dwa wiersze (np. prośby wysłane
  // jednocześnie przez obie osoby).
  const { data: existingRows, error: readError } = await supabase
    .from("contact_requests")
    .select("id, requester_id, recipient_id, status, requester_note, recipient_note, created_at")
    .eq("event_id", scanner.event_id)
    .or(
      `and(requester_id.eq.${scanner.id},recipient_id.eq.${owner.id}),` +
        `and(requester_id.eq.${owner.id},recipient_id.eq.${scanner.id})`,
    );

  if (readError) {
    return {
      status: "error",
      message: "Nie udało się nawiązać kontaktu. Spróbuj ponownie.",
    };
  }

  const now = new Date().toISOString();
  const rows = (existingRows ?? []) as PairContactRow[];

  if (rows.length > 0) {
    // Upgrade dowolnego stanu (pending LUB declined) → accepted. Patrz komentarz
    // funkcji: skan nadpisuje odmowę. Przy wierszach w obu kierunkach zostaje jeden —
    // ten sam niezależnie od tego, która osoba skanuje.
    const plan = planQrConnect(rows, now);
    const { error } = await supabase
      .from("contact_requests")
      .update(plan.update)
      .eq("id", plan.keepId);

    if (error) {
      return {
        status: "error",
        message: "Nie udało się nawiązać kontaktu. Spróbuj ponownie.",
      };
    }

    if (plan.deleteIds.length > 0) {
      const { error: deleteError } = await supabase
        .from("contact_requests")
        .delete()
        .eq("event_id", scanner.event_id)
        .in("id", plan.deleteIds);
      // Kontakt już jest nawiązany — nadmiarowy wiersz zostanie usunięty przy kolejnym skanie.
      if (deleteError) console.error("[connect] duplicate contact cleanup failed:", deleteError.message);
    }
  } else {
    const { error } = await supabase.from("contact_requests").insert({
      event_id: scanner.event_id,
      requester_id: scanner.id,
      recipient_id: owner.id,
      status: "accepted",
      responded_at: now,
    });

    if (error) {
      return {
        status: "error",
        message: "Nie udało się nawiązać kontaktu. Spróbuj ponownie.",
      };
    }
  }

  revalidatePath(`/e/${slug}/contacts`);
  revalidatePath(`/e/${slug}/attendees`);

  // Quest networking_contacts — obie strony zaakceptowanego skanu
  try {
    await Promise.all([
      checkNetworkingQuestProgress(scanner.id, scanner.event_id),
      checkNetworkingQuestProgress(owner.id, owner.event_id),
    ]);
  } catch (err) {
    console.error("[quest] networking hook error (connectViaCode):", err);
  }

  const origin = getOrigin(await headers());
  redirect(buildEventInternalPath(slug, "/contacts", origin));
}

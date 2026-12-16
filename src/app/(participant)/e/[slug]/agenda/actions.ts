"use server";

import { revalidatePath } from "next/cache";
import { getCurrentAttendee } from "@/lib/attendee-session";
import type { Attendee } from "@/lib/attendees";
import { TRANSIENT_MESSAGE } from "@/lib/db-errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { getEventBySlugForRegistration } from "@/lib/events";
import { isProgramVisible } from "@/lib/event-stages";

export type ToggleAgendaState = {
  status: "idle" | "error" | "success";
  message?: string;
  /** Chwilowy błąd (baza) — warto spróbować ponownie; nie oznacza wylogowania ani braku sesji. */
  retryable?: boolean;
};

const TRANSIENT: ToggleAgendaState = { status: "error", message: TRANSIENT_MESSAGE, retryable: true };

export async function toggleAgendaItem(
  slug: string,
  sessionId: string,
): Promise<ToggleAgendaState> {
  // Tożsamość ustalana WYŁĄCZNIE server-side z cookie — nigdy z parametru
  // przekazanego przez klienta. Zapobiega modyfikowaniu cudzej agendy przez
  // podanie cudzego attendee_id.
  // Błąd bazy przy odczycie uczestnika ≠ „sesja wygasła” — wtedy komunikat o chwilowym problemie.
  let attendee: Attendee | null;
  try {
    attendee = await getCurrentAttendee(slug);
  } catch {
    console.error("[agenda] attendee lookup failed");
    return TRANSIENT;
  }

  if (!attendee) {
    return {
      status: "error",
      message: "Sesja wygasła. Zeskanuj swój kod QR ponownie, aby się zalogować.",
    };
  }

  const supabase = createAdminClient();

  const { data: existing, error: readError } = await supabase
    .from("agenda_items")
    .select("session_id")
    .eq("attendee_id", attendee.id)
    .eq("session_id", sessionId)
    .maybeSingle();

  // Nieudany odczyt: nie wiemy, czy sesja już jest w agendzie — bez zgadywania (bez insertu/delete).
  if (readError) {
    console.error("[agenda] agenda_items read failed:", readError.code ?? "");
    return TRANSIENT;
  }

  if (existing) {
    const { error } = await supabase
      .from("agenda_items")
      .delete()
      .eq("attendee_id", attendee.id)
      .eq("session_id", sessionId);

    if (error) {
      return {
        status: "error",
        message: "Nie udało się usunąć sesji z agendy. Spróbuj ponownie.",
      };
    }
  } else {
    // Program ukryty do premiery etapu (event-stages.ts) — nie dodajemy sesji do Mojej agendy.
    // Błąd bazy przy odczycie wydarzenia ≠ „sesja niedostępna”.
    let event: Awaited<ReturnType<typeof getEventBySlugForRegistration>>;
    try {
      event = await getEventBySlugForRegistration(slug);
    } catch {
      console.error("[agenda] event lookup failed");
      return TRANSIENT;
    }
    if (!event || event.id !== attendee.event_id || !isProgramVisible(event)) {
      return { status: "error", message: "Ta sesja nie jest jeszcze dostępna." };
    }
    const { error } = await supabase
      .from("agenda_items")
      .insert({ attendee_id: attendee.id, session_id: sessionId });

    if (error) {
      return {
        status: "error",
        message: "Nie udało się dodać sesji do agendy. Spróbuj ponownie.",
      };
    }
  }

  revalidatePath(`/e/${slug}/agenda`);
  revalidatePath(`/e/${slug}/my-agenda`);
  return { status: "success" };
}

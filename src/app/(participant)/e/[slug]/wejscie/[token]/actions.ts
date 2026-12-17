"use server";

import type { CheckInResult } from "@/lib/reception";
import type { PresenceResult } from "@/lib/access-levels-shared";
import {
  checkInById,
  checkInByQr,
  getAccessLevelByToken,
  getAccessPresence,
  undoCheckIn,
} from "@/lib/access-levels";

// Skan, wpuszczenie z listy i cofnięcie NIE odświeżają strony (revalidatePath): odpowiedź niosłaby
// całą listę uczestników. Panel aktualizuje wiersz z wyniku akcji, a stan z innych stanowisk
// dociąga co chwilę przez staffAccessPresence.

async function resolveLevel(token: string) {
  return getAccessLevelByToken(token);
}

export async function staffCheckInByQr(token: string, checkInToken: string): Promise<CheckInResult> {
  const found = await resolveLevel(token);
  if (!found) return { ok: false, error: "link_inactive" };
  return checkInByQr(found.level, checkInToken, "staff");
}

export async function staffCheckInById(token: string, attendeeId: string): Promise<CheckInResult> {
  const found = await resolveLevel(token);
  // Lista nie pokazuje wyniku akcji, tylko błąd: rzucamy, żeby obsługa zobaczyła komunikat.
  if (!found) throw new Error("Token nieaktywny");
  return checkInById(found.level, attendeeId, "staff");
}

export async function staffUndoCheckIn(token: string, attendeeId: string): Promise<void> {
  const found = await resolveLevel(token);
  if (!found) throw new Error("Token nieaktywny");
  await undoCheckIn(found.level, attendeeId);
}

/** Kto już wszedł (synchronizacja między stanowiskami); wyłączony link = link_inactive. */
export async function staffAccessPresence(token: string): Promise<PresenceResult> {
  const found = await resolveLevel(token);
  if (!found) return { ok: false, error: "link_inactive" };
  return { ok: true, present: await getAccessPresence(found.level) };
}

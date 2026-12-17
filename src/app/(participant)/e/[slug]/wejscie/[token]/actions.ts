"use server";

import type { CheckInResult } from "@/lib/reception";
import {
  checkInById,
  checkInByQr,
  getAccessLevelByToken,
  undoCheckIn,
} from "@/lib/access-levels";

// Skan, wpuszczenie z listy i cofnięcie NIE odświeżają strony (revalidatePath): odpowiedź niosłaby
// całą listę uczestników. Panel aktualizuje wiersz z wyniku akcji, a stan z innych stanowisk
// dociąga co chwilę trasą /api/staff-presence (nie akcją: akcje idą po kolei i blokowałyby skan).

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

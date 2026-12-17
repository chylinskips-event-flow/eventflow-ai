"use server";

import type { CheckInResult } from "@/lib/reception";
import { getMealByToken, redeemById, redeemByQr, undoRedemption } from "@/lib/meals";

// Skan, wydanie z listy i cofnięcie NIE odświeżają strony (revalidatePath): odpowiedź niosłaby
// całą listę uczestników. Panel aktualizuje wiersz z wyniku akcji, a stan z innych stanowisk
// dociąga co chwilę trasą /api/staff-presence (nie akcją: akcje idą po kolei i blokowałyby skan).

async function resolveMeal(token: string) {
  const found = await getMealByToken(token);
  if (!found) throw new Error("Token nieaktywny");
  return found;
}

export async function staffRedeemByQr(token: string, checkInToken: string): Promise<CheckInResult> {
  const { meal } = await resolveMeal(token);
  return redeemByQr(meal, checkInToken, "staff");
}

export async function staffRedeemById(token: string, attendeeId: string): Promise<CheckInResult> {
  const { meal } = await resolveMeal(token);
  return redeemById(meal, attendeeId, "staff");
}

export async function staffUndoRedemption(token: string, attendeeId: string): Promise<void> {
  const { meal } = await resolveMeal(token);
  await undoRedemption(meal, attendeeId);
}

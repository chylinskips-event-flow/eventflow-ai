"use server";

import type { CheckInResult } from "@/lib/reception";
import type { PresenceResult } from "@/lib/meals-shared";
import { getMealByToken, getMealPresence, redeemById, redeemByQr, undoRedemption } from "@/lib/meals";

// Skan, wydanie z listy i cofnięcie NIE odświeżają strony (revalidatePath): odpowiedź niosłaby
// całą listę uczestników. Panel aktualizuje wiersz z wyniku akcji, a stan z innych stanowisk
// dociąga co chwilę przez staffMealPresence.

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

/** Kto już odebrał posiłek (synchronizacja między stanowiskami); wyłączony link = link_inactive. */
export async function staffMealPresence(token: string): Promise<PresenceResult> {
  const found = await getMealByToken(token);
  if (!found) return { ok: false, error: "link_inactive" };
  return { ok: true, present: await getMealPresence(found.meal) };
}

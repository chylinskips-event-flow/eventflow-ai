"use server";

import { revalidatePath } from "next/cache";
import type { CheckInResult } from "@/lib/reception";
import { checkInById, checkInByQr, getAccessLevelByToken, undoCheckIn } from "@/lib/access-levels";

async function resolveLevel(token: string) {
  return getAccessLevelByToken(token);
}

export async function staffCheckInByQr(token: string, checkInToken: string): Promise<CheckInResult> {
  const found = await resolveLevel(token);
  if (!found) return { ok: false, error: "link_inactive" };
  const result = await checkInByQr(found.level, checkInToken, "staff");
  revalidatePath(`/e/${found.event.slug}/wejscie/${token}`);
  return result;
}

export async function staffCheckInById(token: string, attendeeId: string): Promise<CheckInResult> {
  const found = await resolveLevel(token);
  // Lista nie pokazuje wyniku akcji, tylko błąd: rzucamy, żeby obsługa zobaczyła komunikat.
  if (!found) throw new Error("Token nieaktywny");
  const result = await checkInById(found.level, attendeeId, "staff");
  revalidatePath(`/e/${found.event.slug}/wejscie/${token}`);
  return result;
}

export async function staffUndoCheckIn(token: string, attendeeId: string): Promise<void> {
  const found = await resolveLevel(token);
  if (!found) throw new Error("Token nieaktywny");
  await undoCheckIn(found.level, attendeeId);
  revalidatePath(`/e/${found.event.slug}/wejscie/${token}`);
}

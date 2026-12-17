"use server";

import { revalidatePath } from "next/cache";
import { getOwnEvent } from "@/lib/events";
import type { CheckInResult } from "@/lib/reception";
import type { PresenceResult } from "@/lib/access-levels-shared";
import {
  checkInById,
  checkInByQr,
  createAccessLevel,
  deleteAccessLevel,
  getAccessPresence,
  getEventAccessLevel,
  grantAccess,
  renameAccessLevel,
  revokeAccess,
  setAccessCapacity,
  setAccessToken,
  undoCheckIn,
  type AccessActionResult,
} from "@/lib/access-levels";

async function verifyLevel(eventId: string, levelId: string) {
  const event = await getOwnEvent(eventId);
  if (!event) throw new Error("Brak dostępu");
  const level = await getEventAccessLevel(eventId, levelId);
  if (!level) throw new Error("Brak wejścia");
  return level;
}

// Tylko dla zmian ustawień, wejść, linku i uprawnień. Skan, wpuszczenie z listy i cofnięcie nie
// odświeżają stron: odpowiedź niosłaby całą listę — panel aktualizuje wiersz z wyniku akcji.
function refresh(eventId: string, levelId?: string) {
  revalidatePath(`/admin/events/${eventId}/access`);
  if (levelId) {
    revalidatePath(`/admin/events/${eventId}/access/${levelId}`);
    revalidatePath(`/admin/events/${eventId}/access/${levelId}/skanuj`);
  }
}

export async function addAccessLevel(eventId: string, name: string, capacity: string): Promise<AccessActionResult> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, error: "Brak dostępu do wydarzenia." };
  const result = await createAccessLevel(eventId, name, capacity);
  refresh(eventId);
  return result;
}

export async function updateAccessLevel(
  eventId: string,
  levelId: string,
  name: string,
  capacity: string,
): Promise<AccessActionResult> {
  const level = await verifyLevel(eventId, levelId);
  if (name.trim() !== level.name) {
    const renamed = await renameAccessLevel(level, name);
    if (!renamed.ok) return renamed;
  }
  const result = await setAccessCapacity(level, capacity);
  refresh(eventId, levelId);
  return result;
}

export async function removeAccessLevel(eventId: string, levelId: string): Promise<AccessActionResult> {
  const level = await verifyLevel(eventId, levelId);
  const result = await deleteAccessLevel(level);
  refresh(eventId);
  return result;
}

export async function renewAccessLink(eventId: string, levelId: string): Promise<void> {
  const level = await verifyLevel(eventId, levelId);
  await setAccessToken(level, crypto.randomUUID());
  refresh(eventId, levelId);
}

export async function disableAccessLink(eventId: string, levelId: string): Promise<void> {
  const level = await verifyLevel(eventId, levelId);
  await setAccessToken(level, null);
  refresh(eventId, levelId);
}

export async function grantAccessTo(
  eventId: string,
  levelId: string,
  attendeeIds: string[],
): Promise<AccessActionResult> {
  const level = await verifyLevel(eventId, levelId);
  const result = await grantAccess(level, attendeeIds);
  refresh(eventId, levelId);
  return result;
}

export async function revokeAccessFrom(
  eventId: string,
  levelId: string,
  attendeeIds: string[],
): Promise<AccessActionResult> {
  const level = await verifyLevel(eventId, levelId);
  const result = await revokeAccess(level, attendeeIds);
  refresh(eventId, levelId);
  return result;
}

export async function organizerCheckInByQr(
  eventId: string,
  levelId: string,
  checkInToken: string,
): Promise<CheckInResult> {
  const level = await verifyLevel(eventId, levelId);
  return checkInByQr(level, checkInToken, "organizer");
}

export async function organizerCheckInById(
  eventId: string,
  levelId: string,
  attendeeId: string,
): Promise<CheckInResult> {
  const level = await verifyLevel(eventId, levelId);
  return checkInById(level, attendeeId, "organizer");
}

export async function organizerUndoCheckIn(eventId: string, levelId: string, attendeeId: string): Promise<void> {
  const level = await verifyLevel(eventId, levelId);
  await undoCheckIn(level, attendeeId);
}

/** Kto już wszedł (synchronizacja panelu skanowania z innymi stanowiskami). */
export async function organizerAccessPresence(eventId: string, levelId: string): Promise<PresenceResult> {
  const level = await verifyLevel(eventId, levelId);
  return { ok: true, present: await getAccessPresence(level) };
}

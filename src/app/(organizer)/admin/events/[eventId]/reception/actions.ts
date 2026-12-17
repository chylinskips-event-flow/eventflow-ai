"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getOrigin } from "@/lib/request-origin";
import { getOwnEvent } from "@/lib/events";
import { featureGate } from "@/lib/entitlements";
import type { BadgeLabelResult } from "@/lib/badge-label-core";
import {
  checkInByQr,
  checkInById,
  undoCheckIn,
  getBadgeLabel,
  getReceptionPresence,
  generateReceptionToken,
  revokeReceptionToken,
  type CheckInResult,
  type ReceptionPresenceResult,
} from "@/lib/reception";

// Skan, meldowanie i cofnięcie NIE odświeżają strony (bez revalidatePath): odpowiedź niosłaby
// całą listę uczestników. Panel aktualizuje wiersz z wyniku akcji, a stan innych stanowisk
// dociąga lekką akcją organizerReceptionPresence. Akcje linku (token) odświeżają — slot linku
// renderuje serwer.

/** Check-in i identyfikatory — także rola recepcji w zespole organizacji. */
async function verifyReception(eventId: string) {
  const event = await getOwnEvent(eventId, "reception");
  if (!event) throw new Error("Brak dostępu");
  return event;
}

/** Link recepcji (token) — tylko organizator. */
async function verifyOrganizer(eventId: string) {
  const event = await getOwnEvent(eventId);
  if (!event) throw new Error("Brak dostępu");
  return event;
}

export async function organizerBadgeLabel(
  eventId: string,
  attendeeId: string,
): Promise<BadgeLabelResult> {
  const event = await getOwnEvent(eventId, "reception");
  if (!event) return { ok: false, error: "Brak dostępu do wydarzenia." };
  const gate = await featureGate(event.organization_id, "badges");
  if (!gate.ok) return { ok: false, error: gate.message };
  return getBadgeLabel(event, attendeeId, getOrigin(await headers()));
}

export async function organizerCheckInByQr(
  eventId: string,
  checkInToken: string,
): Promise<CheckInResult> {
  await verifyReception(eventId);
  return checkInByQr(eventId, checkInToken, "organizer");
}

export async function organizerCheckInById(
  eventId: string,
  attendeeId: string,
): Promise<CheckInResult> {
  await verifyReception(eventId);
  return checkInById(eventId, attendeeId, "organizer");
}

export async function organizerUndoCheckIn(
  eventId: string,
  attendeeId: string,
): Promise<void> {
  await verifyReception(eventId);
  await undoCheckIn(eventId, attendeeId);
}

/** Kto jest obecny (id i godzina) — synchronizacja panelu z innymi stanowiskami co kilkanaście sekund. */
export async function organizerReceptionPresence(
  eventId: string,
): Promise<ReceptionPresenceResult> {
  await verifyReception(eventId);
  return { ok: true, present: await getReceptionPresence(eventId) };
}

export async function organizerGenerateReceptionToken(
  eventId: string,
): Promise<string> {
  await verifyOrganizer(eventId);
  const token = await generateReceptionToken(eventId);
  revalidatePath(`/admin/events/${eventId}/reception`);
  return token;
}

export async function organizerRevokeReceptionToken(
  eventId: string,
): Promise<void> {
  await verifyOrganizer(eventId);
  await revokeReceptionToken(eventId);
  revalidatePath(`/admin/events/${eventId}/reception`);
}

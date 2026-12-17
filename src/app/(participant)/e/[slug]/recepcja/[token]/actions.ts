"use server";

import { headers } from "next/headers";
import { getOrigin } from "@/lib/request-origin";
import { featureGate } from "@/lib/entitlements";
import type { BadgeLabelResult } from "@/lib/badge-label-core";
import type { LinkInactiveResult, UndoCheckInResult } from "@/lib/reception-feedback";
import {
  getEventByReceptionToken,
  getReceptionPresence,
  checkInByQr,
  checkInById,
  undoCheckIn,
  getBadgeLabel,
  type CheckInResult,
  type ReceptionPresenceResult,
} from "@/lib/reception";

// Link wyłączony w trakcie zmiany (lub wydarzenie usunięte / zawieszone): zwracamy wynik
// zamiast rzucać — panel pokazuje „Link nieaktywny” zamiast błędu aplikacji.
const LINK_INACTIVE: LinkInactiveResult = { ok: false, error: "link_inactive" };

// Skan, meldowanie i cofnięcie NIE odświeżają strony (bez revalidatePath): odpowiedź niosłaby
// całą listę uczestników. Panel aktualizuje wiersz z wyniku akcji, a stan innych stanowisk
// dociąga lekką akcją staffReceptionPresence.

export async function staffBadgeLabel(
  receptionToken: string,
  attendeeId: string,
): Promise<BadgeLabelResult> {
  const event = await getEventByReceptionToken(receptionToken);
  if (!event) return { ok: false, error: "Link recepcji jest nieaktywny." };
  const gate = await featureGate(event.organization_id, "badges");
  if (!gate.ok) return { ok: false, error: gate.message };
  return getBadgeLabel(event, attendeeId, getOrigin(await headers()));
}

export async function staffCheckInByQr(
  receptionToken: string,
  checkInToken: string,
): Promise<CheckInResult> {
  const event = await getEventByReceptionToken(receptionToken);
  if (!event) return LINK_INACTIVE;
  return checkInByQr(event.id, checkInToken, "staff");
}

export async function staffCheckInById(
  receptionToken: string,
  attendeeId: string,
): Promise<CheckInResult> {
  const event = await getEventByReceptionToken(receptionToken);
  if (!event) return LINK_INACTIVE;
  return checkInById(event.id, attendeeId, "staff");
}

export async function staffUndoCheckIn(
  receptionToken: string,
  attendeeId: string,
): Promise<UndoCheckInResult> {
  const event = await getEventByReceptionToken(receptionToken);
  if (!event) return LINK_INACTIVE;
  await undoCheckIn(event.id, attendeeId);
  return { ok: true };
}

/** Kto jest obecny (id i godzina) — synchronizacja panelu z innymi stanowiskami co kilkanaście sekund. */
export async function staffReceptionPresence(
  receptionToken: string,
): Promise<ReceptionPresenceResult> {
  const event = await getEventByReceptionToken(receptionToken);
  if (!event) return LINK_INACTIVE;
  return { ok: true, present: await getReceptionPresence(event.id) };
}

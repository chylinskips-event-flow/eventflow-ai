// Stan obecności dla stanowisk obsługi (trasa /api/staff-presence) i wspólna weryfikacja dostępu
// organizatora do posiłku / wejścia — ta sama w akcjach panelu i w trasie.

import { getOwnEvent } from "@/lib/events";
import { getEventByReceptionToken, getReceptionPresence } from "@/lib/reception";
import { getEventMeal, getMealByToken, getMealPresence } from "@/lib/meals";
import { getAccessLevelByToken, getAccessPresence, getEventAccessLevel } from "@/lib/access-levels";
import type { Meal } from "@/lib/meals-shared";
import type { AccessLevel } from "@/lib/access-levels-shared";
import type { PresenceRequest, PresenceResponse } from "@/lib/staff-presence-shared";

/** Posiłek wydarzenia, którym zarządza zalogowany organizator; null = brak dostępu albo obcy posiłek. */
export async function getOwnEventMeal(eventId: string, mealId: string): Promise<Meal | null> {
  const event = await getOwnEvent(eventId);
  if (!event) return null;
  return getEventMeal(eventId, mealId);
}

/** Wejście wydarzenia, którym zarządza zalogowany organizator; null = brak dostępu albo obce wejście. */
export async function getOwnEventAccessLevel(eventId: string, levelId: string): Promise<AccessLevel | null> {
  const event = await getOwnEvent(eventId);
  if (!event) return null;
  return getEventAccessLevel(eventId, levelId);
}

export type StaffPresenceResult = PresenceResponse | { ok: false; error: "forbidden" };

const LINK_INACTIVE = { ok: false, error: "link_inactive" } as const;
const FORBIDDEN = { ok: false, error: "forbidden" } as const;

/**
 * Kto jest obecny (id i godzina) — dla linku obsługi (token: wyłączony = link_inactive) albo panelu
 * organizatora (brak uprawnień = forbidden; recepcja także dla roli „reception” w zespole).
 * Błąd bazy rzuca (TransientDbError) — trasa odpowiada 503.
 */
export async function loadStaffPresence(req: PresenceRequest): Promise<StaffPresenceResult> {
  if ("token" in req) {
    if (req.scope === "reception") {
      const event = await getEventByReceptionToken(req.token);
      if (!event) return LINK_INACTIVE;
      return { ok: true, present: await getReceptionPresence(event.id) };
    }
    if (req.scope === "meal") {
      const found = await getMealByToken(req.token);
      if (!found) return LINK_INACTIVE;
      return { ok: true, present: await getMealPresence(found.meal) };
    }
    const found = await getAccessLevelByToken(req.token);
    if (!found) return LINK_INACTIVE;
    return { ok: true, present: await getAccessPresence(found.level) };
  }

  if (req.scope === "reception") {
    const event = await getOwnEvent(req.eventId, "reception");
    if (!event) return FORBIDDEN;
    return { ok: true, present: await getReceptionPresence(req.eventId) };
  }
  if (req.scope === "meal") {
    const meal = await getOwnEventMeal(req.eventId, req.mealId);
    if (!meal) return FORBIDDEN;
    return { ok: true, present: await getMealPresence(meal) };
  }
  const level = await getOwnEventAccessLevel(req.eventId, req.levelId);
  if (!level) return FORBIDDEN;
  return { ok: true, present: await getAccessPresence(level) };
}

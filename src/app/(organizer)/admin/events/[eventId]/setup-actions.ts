"use server";

import { revalidatePath } from "next/cache";
import { invalidatePublicEvent } from "@/lib/public-event-tags";
import { getOwnEvent } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseExternalSiteUrl } from "@/lib/external-site";
import { customDomainCollision } from "@/lib/external-site-server";
import { parseSetupProfile } from "@/lib/setup-profile";

export type SetupResult = { ok: true } | { ok: false; message: string };

/**
 * Kreator scenariuszy: zapis odpowiedzi (events.setup_profile) i ustawień, które z nich wynikają —
 * adres własnej strony (albo strona w Eventro) i akceptacja zgłoszeń przy rejestracji bez biletów.
 */
export async function saveSetupProfile(eventId: string, rawProfile: unknown, rawSiteUrl: string): Promise<SetupResult> {
  const event = await getOwnEvent(eventId);
  if (!event) return { ok: false, message: "Brak dostępu do wydarzenia." };

  const profile = parseSetupProfile(rawProfile);
  if (!profile) return { ok: false, message: "Odpowiedz na wszystkie pytania." };

  let externalSiteUrl: string | null = null;
  if (profile.site === "own") {
    const parsed = parseExternalSiteUrl(rawSiteUrl, process.env.ROOT_DOMAIN ?? "eventro.pl", {
      forRedirect: Boolean(event.external_site_redirect),
    });
    if (!parsed.ok) return { ok: false, message: parsed.message };
    if (!parsed.url) return { ok: false, message: "Podaj adres swojej strony wydarzenia." };
    externalSiteUrl = parsed.url;
    // Przy włączonym przekierowaniu adres nie może prowadzić z powrotem do Eventro (własna domena).
    if (event.external_site_redirect) {
      const collision = await customDomainCollision(externalSiteUrl);
      if (collision) return { ok: false, message: collision };
    }
  }

  const update: Record<string, unknown> = {
    setup_profile: profile,
    external_site_url: externalSiteUrl,
    updated_at: new Date().toISOString(),
  };
  // Strona w Eventro jako główna: bez adresu nie ma dokąd przekierować.
  if (!externalSiteUrl && event.external_site_redirect) update.external_site_redirect = false;
  if (profile.entry === "free") update.requires_approval = false;
  if (profile.entry === "approval") update.requires_approval = true;

  const { error } = await createAdminClient().from("events").update(update).eq("id", event.id);
  if (error) {
    console.error("[setup] save failed", JSON.stringify({ code: error.code, message: error.message }));
    return { ok: false, message: "Nie udało się zapisać. Spróbuj ponownie." };
  }
  invalidatePublicEvent(event.id);
  revalidatePath(`/admin/events/${event.id}`, "layout");
  return { ok: true };
}

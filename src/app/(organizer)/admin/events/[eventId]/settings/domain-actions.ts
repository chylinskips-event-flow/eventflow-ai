"use server";

import { revalidatePath } from "next/cache";
import { invalidatePublicEvent } from "@/lib/public-event-tags";
import { getOwnEvent } from "@/lib/events";
import { featureGate } from "@/lib/entitlements";
import { isStalePendingClaim, validateCustomDomain } from "@/lib/custom-domain-core";
import { checkCustomDomain, getEventCustomDomain, type CustomDomainRow, type CustomDomainView } from "@/lib/custom-domain";
import { addDomain, getDomainDetails, removeDomain, vercelDomainsConfigured, verifyDomain } from "@/lib/vercel-domains";
import { createAdminClient } from "@/lib/supabase/admin";
import { hostVariants } from "@/lib/external-site";

export type DomainActionState = {
  status: "idle" | "error" | "success";
  message?: string;
  view?: CustomDomainView | null;
};

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "eventro.pl";

async function ownEvent(eventId: string) {
  const event = await getOwnEvent(eventId);
  if (!event) return { error: "Brak dostępu do wydarzenia." } as const;
  const gate = await featureGate(event.organization_id, "custom_domain");
  if (!gate.ok) return { error: gate.message } as const;
  if (!vercelDomainsConfigured()) {
    return { error: "Podpinanie domen działa tylko na produkcji (eventro.pl)." } as const;
  }
  return { event } as const;
}

function revalidate(eventId: string) {
  invalidatePublicEvent(eventId);
  revalidatePath(`/admin/events/${eventId}/settings`);
}

/** Podpina własną domenę: walidacja → dodanie do projektu Vercel → zapis. */
export async function connectCustomDomain(
  eventId: string,
  _prev: DomainActionState,
  form: FormData,
): Promise<DomainActionState> {
  const ctx = await ownEvent(eventId);
  if ("error" in ctx) return { status: "error", message: ctx.error };
  const raw = form.get("domain");
  const check = validateCustomDomain(typeof raw === "string" ? raw : "", ROOT_DOMAIN);
  if (!check.ok) return { status: "error", message: check.error };
  const domain = check.domain;
  // Domena, na którą wydarzenie przekierowuje gości, zapętliłaby przekierowanie.
  const redirectHost = ctx.event.external_site_redirect && ctx.event.external_site_url
    ? new URL(ctx.event.external_site_url).hostname
    : null;
  if (redirectHost && hostVariants(redirectHost).includes(domain.toLowerCase())) {
    return {
      status: "error",
      message: "Na tę domenę przekierowujesz gości (Własna strona). Wyłącz przekierowanie albo podaj inną domenę.",
    };
  }

  if (await getEventCustomDomain(eventId)) {
    return { status: "error", message: "To wydarzenie ma już domenę. Odłącz ją, żeby podpiąć inną." };
  }
  const admin = createAdminClient();
  const { data: taken } = await admin
    .from("event_custom_domains")
    .select("event_id, verified_at, created_at, ownership_verified_at")
    .eq("domain", domain)
    .maybeSingle();
  if (taken) {
    // Niezweryfikowana domena innego wydarzenia nie blokuje jej na zawsze: po terminie zwalniamy
    // zapis (bez usuwania z Vercela — przejmuje ją nowe wydarzenie po ustawieniu DNS).
    if (!isStalePendingClaim(taken)) {
      return { status: "error", message: "Ta domena jest już podpięta do innego wydarzenia." };
    }
    await admin
      .from("event_custom_domains")
      .delete()
      .eq("domain", domain)
      .is("verified_at", null)
      .is("ownership_verified_at", null);
  }

  // Najpierw zapis w bazie (unikalna domena = blokada przed równoległym podpięciem), potem Vercel.
  const { error } = await admin.from("event_custom_domains").insert({ event_id: eventId, domain });
  if (error) {
    console.error("[custom-domain] insert failed:", error.message);
    return {
      status: "error",
      message: error.code === "23505" ? "Ta domena jest już podpięta do innego wydarzenia." : "Nie udało się zapisać domeny.",
    };
  }
  const release = () => admin.from("event_custom_domains").delete().eq("event_id", eventId).eq("domain", domain);

  const added = await addDomain(domain);
  if (!added.ok) {
    await release();
    return { status: "error", message: "Nie udało się dodać domeny. Sprawdź nazwę i spróbuj ponownie." };
  }
  if (added.alreadyExists) {
    // Domena już jest w Vercelu. W innym projekcie — cudza. W naszym, ale bez żadnego wydarzenia —
    // to domena platformy (np. inna marka albo alias), której organizator nie może przejąć.
    // Wyjątek: zwolniona niezweryfikowana domena innego wydarzenia (zapis usunięty wyżej).
    const details = await getDomainDetails(domain);
    if (!details?.inProject) {
      await release();
      return { status: "error", message: "Ta domena jest używana w innym serwisie. Usuń ją tam albo wybierz inną." };
    }
    if (!taken) {
      await release();
      return {
        status: "error",
        message: "Tej domeny nie można podpiąć. Jeśli należy do Ciebie, napisz do nas przez formularz kontaktowy.",
      };
    }
  }

  // Świeży odczyt (nie getEventCustomDomain — jego wynik z początku żądania jest w cache: brak domeny).
  const { data: row } = await admin
    .from("event_custom_domains")
    .select("event_id, domain, created_at, verified_at, last_checked_at, ownership_token, ownership_verified_at")
    .eq("event_id", eventId)
    .maybeSingle();
  if (!row) return { status: "error", message: "Nie udało się zapisać domeny." };
  const view = await checkCustomDomain(row as CustomDomainRow);
  revalidate(eventId);
  return { status: "success", message: "Domena dodana. Ustaw rekord DNS poniżej.", view };
}

/** Ponowne sprawdzenie DNS i weryfikacji (przycisk „Sprawdź ponownie”). */
export async function recheckCustomDomain(eventId: string): Promise<DomainActionState> {
  const ctx = await ownEvent(eventId);
  if ("error" in ctx) return { status: "error", message: ctx.error };
  const row = await getEventCustomDomain(eventId);
  if (!row) return { status: "error", message: "Brak domeny." };
  const details = await getDomainDetails(row.domain);
  if (details?.inProject && !details.verified) await verifyDomain(row.domain);
  const view = await checkCustomDomain(row);
  revalidate(eventId);
  return {
    status: "success",
    message: view.state === "active" ? "Domena działa." : "Sprawdzone: DNS jeszcze nie jest gotowy.",
    view,
  };
}

/** Odłącza domenę: usuwa z projektu Vercel, potem z bazy (strona zostaje pod adresem eventro.pl). */
export async function removeCustomDomain(eventId: string): Promise<DomainActionState> {
  const event = await getOwnEvent(eventId);
  if (!event) return { status: "error", message: "Brak dostępu do wydarzenia." };
  const row = await getEventCustomDomain(eventId);
  if (!row) return { status: "success", view: null };
  if (vercelDomainsConfigured()) {
    const removed = await removeDomain(row.domain);
    if (!removed.ok) return { status: "error", message: "Nie udało się odłączyć domeny. Spróbuj ponownie." };
  }
  const { error } = await createAdminClient().from("event_custom_domains").delete().eq("event_id", eventId);
  if (error) return { status: "error", message: "Nie udało się odłączyć domeny. Spróbuj ponownie." };
  revalidate(eventId);
  return { status: "success", message: "Domena odłączona.", view: null };
}

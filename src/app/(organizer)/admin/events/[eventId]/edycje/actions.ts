"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getOwnEventOrgWide } from "@/lib/events";
import { featureGate, getLimit } from "@/lib/entitlements";
import { parseDateTimeLocal } from "@/lib/format";
import { slugify, validateSlug } from "@/lib/slug";
import { checkEventSlug, suggestEventSlug, takenSlugMessage } from "@/lib/event-slug";
import { matchShiftedSessions, parseCopyOptions, suggestSeriesName } from "@/lib/event-series-core";
import { copyEditionAssets } from "@/lib/event-series-assets";
import { createAdminClient } from "@/lib/supabase/admin";
import { getNoShowConfig, hasNoShowColumns } from "@/lib/no-show-core";

export type EditionFormState = {
  status: "idle" | "error" | "success";
  message?: string;
  field?: "name" | "slug" | "starts_at" | "ends_at" | "series_name" | "event";
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function ownEventWithFeature(eventId: string) {
  const event = await getOwnEventOrgWide(eventId);
  if (!event) return { error: "Brak dostępu do wydarzenia." } as const;
  const gate = await featureGate(event.organization_id, "multi_edition");
  if (!gate.ok) return { error: gate.message } as const;
  return { event } as const;
}

function text(form: FormData, key: string, max = 200): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** Kolejna edycja jako kopia wydarzenia (w jednej transakcji w bazie), potem kopia plików. */
export async function createNextEdition(
  eventId: string,
  _prev: EditionFormState,
  form: FormData,
): Promise<EditionFormState> {
  const ctx = await ownEventWithFeature(eventId);
  if ("error" in ctx) return { status: "error", message: ctx.error };
  const { event } = ctx;

  const name = text(form, "name");
  const slug = slugify(text(form, "slug", 100));
  const startsAt = text(form, "starts_at", 40);
  const endsAt = text(form, "ends_at", 40);
  if (!name) return { status: "error", field: "name", message: "Podaj nazwę nowej edycji." };
  const slugError = validateSlug(slug);
  if (slugError) return { status: "error", field: "slug", message: slugError };
  if (!startsAt) return { status: "error", field: "starts_at", message: "Podaj datę i godzinę rozpoczęcia." };
  if (!endsAt) return { status: "error", field: "ends_at", message: "Podaj datę i godzinę zakończenia." };
  if (!event.starts_at) return { status: "error", message: "Ustaw najpierw termin tego wydarzenia." };

  const startsIso = parseDateTimeLocal(startsAt, event.timezone);
  const endsIso = parseDateTimeLocal(endsAt, event.timezone);
  if (new Date(endsIso).getTime() <= new Date(startsIso).getTime()) {
    return { status: "error", field: "ends_at", message: "Data zakończenia musi być późniejsza niż data rozpoczęcia." };
  }

  const admin = createAdminClient();
  const maxEvents = await getLimit(event.organization_id, "max_events");
  if (maxEvents != null) {
    const { count } = await admin
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", event.organization_id)
      .is("deleted_at", null)
      .in("status", ["draft", "published", "live"]);
    if ((count ?? 0) >= maxEvents) {
      return {
        status: "error",
        message: `Twój pakiet pozwala na ${maxEvents} aktywne wydarzenia naraz. Zakończ lub usuń wydarzenie, żeby dodać edycję.`,
      };
    }
  }

  const availability = await checkEventSlug(slug).catch(() => null);
  if (availability?.status === "taken") {
    return { status: "error", field: "slug", message: takenSlugMessage(availability.suggestion) };
  }

  const { data: newId, error } = await admin.rpc("clone_event_edition", {
    p_source_id: event.id,
    p_name: name,
    p_slug: slug,
    p_starts_at: startsIso,
    p_ends_at: endsIso,
    p_series_name: suggestSeriesName(event.name),
    p_options: parseCopyOptions(form),
  });
  if (error || typeof newId !== "string") {
    if (error?.code === "23505") {
      const suggestion = await suggestEventSlug(slug).catch(() => null);
      return { status: "error", field: "slug", message: takenSlugMessage(suggestion) };
    }
    console.error("[editions] clone failed:", error?.message);
    return { status: "error", message: "Nie udało się utworzyć edycji. Spróbuj ponownie." };
  }

  // Ustawienia dodane po funkcji klonowania w bazie: obowiązkowe dane uczestnika, zdjęcie na identyfikatorze, styl strony.
  const { error: settingsError } = await admin
    .from("events")
    .update({
      required_attendee_fields: event.required_attendee_fields ?? [],
      badge_avatar: event.badge_avatar ?? "zdjecie_lub_inicjaly",
      page_style: event.page_style ?? {},
    })
    .eq("id", newId);
  if (settingsError) console.error("[editions] settings copy failed:", settingsError.message);

  // Opłata za nieobecność i dane do faktury (kolumny z migracji 20261231160000); termin odwołania
  // liczy się od daty nowej edycji.
  if (hasNoShowColumns(event)) {
    const noShow = getNoShowConfig(event);
    const { error: noShowError } = await admin
      .from("events")
      .update({
        no_show_fee_net: noShow.feeNet,
        free_cancel_days: noShow.freeCancelDays,
        registration_invoice: noShow.invoiceMode,
      })
      .eq("id", newId);
    if (noShowError) console.error("[editions] no-show settings copy failed:", noShowError.code);
  }

  // Nowa edycja zaczyna od premiery: skopiowany program i partnerzy są ukryci, dopóki organizator
  // nie zamknie etapu (event-stages.ts). Osobno, żeby brak kolumn nie blokował kopii ustawień.
  const { error: premiereError } = await admin
    .from("events")
    .update({ program_hidden: true, partners_hidden: true })
    .eq("id", newId);
  if (premiereError) console.error("[editions] premiere flags failed:", premiereError.code);

  // Wyłączone pytania z sali przy sesjach: funkcja klonowania kopiuje sesje z przesunięciem dat
  // o różnicę początków wydarzeń — dopasowujemy po tytule i przesuniętym początku.
  await copySessionQuestionSettings(admin, event, newId, startsIso).catch((e) =>
    console.error("[editions] session settings copy failed:", e instanceof Error ? e.message : e),
  );

  const failedFiles = await copyEditionAssets(event.id, newId).catch((e) => {
    console.error("[editions] asset copy failed:", e instanceof Error ? e.message : e);
    return 1;
  });

  revalidatePath("/admin");
  revalidatePath(`/admin/events/${event.id}/edycje`);
  redirect(`/admin/events/${newId}/edycje?utworzono=${failedFiles > 0 ? "pliki" : "1"}`);
}

/** Zmiana nazwy serii (widoczna tylko w panelu organizatora). */
export async function renameSeries(eventId: string, _prev: EditionFormState, form: FormData): Promise<EditionFormState> {
  const ctx = await ownEventWithFeature(eventId);
  if ("error" in ctx) return { status: "error", message: ctx.error };
  const name = text(form, "series_name", 120);
  if (!name) return { status: "error", field: "series_name", message: "Podaj nazwę serii." };
  if (!ctx.event.series_id) return { status: "error", message: "To wydarzenie nie należy do serii." };
  const { error } = await createAdminClient()
    .from("event_series")
    .update({ name })
    .eq("id", ctx.event.series_id)
    .eq("organization_id", ctx.event.organization_id);
  if (error) return { status: "error", message: "Nie udało się zapisać nazwy." };
  revalidatePath(`/admin/events/${eventId}/edycje`);
  revalidatePath("/admin");
  return { status: "success", message: "Nazwa serii zapisana." };
}

/** Dołączenie istniejącego wydarzenia (np. zeszłorocznego) do serii tego wydarzenia. */
export async function attachEventToSeries(eventId: string, _prev: EditionFormState, form: FormData): Promise<EditionFormState> {
  const ctx = await ownEventWithFeature(eventId);
  if ("error" in ctx) return { status: "error", message: ctx.error };
  const { event } = ctx;
  const otherId = text(form, "event_id", 40);
  if (!UUID.test(otherId) || otherId === event.id) {
    return { status: "error", field: "event", message: "Wybierz wydarzenie." };
  }

  const admin = createAdminClient();
  const { data: other } = await admin
    .from("events")
    .select("id, series_id")
    .eq("id", otherId)
    .eq("organization_id", event.organization_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!other) return { status: "error", field: "event", message: "Wybierz wydarzenie." };
  if (other.series_id) return { status: "error", field: "event", message: "To wydarzenie należy już do innej serii." };

  let seriesId = event.series_id ?? null;
  if (!seriesId) {
    const { data: created, error } = await admin
      .from("event_series")
      .insert({ organization_id: event.organization_id, name: suggestSeriesName(event.name) })
      .select("id")
      .single();
    if (error || !created) return { status: "error", message: "Nie udało się utworzyć serii." };
    seriesId = created.id as string;
    const { error: linkError } = await admin.from("events").update({ series_id: seriesId }).eq("id", event.id);
    if (linkError) return { status: "error", message: "Nie udało się utworzyć serii." };
  }
  const { error } = await admin.from("events").update({ series_id: seriesId }).eq("id", otherId);
  if (error) return { status: "error", message: "Nie udało się dołączyć wydarzenia." };
  revalidatePath(`/admin/events/${eventId}/edycje`);
  revalidatePath("/admin");
  return { status: "success", message: "Wydarzenie dołączone do serii." };
}

/** Odłączenie tego wydarzenia od serii; pusta seria jest usuwana. */
export async function leaveSeries(eventId: string): Promise<EditionFormState> {
  const event = await getOwnEventOrgWide(eventId);
  if (!event) return { status: "error", message: "Brak dostępu do wydarzenia." };
  if (!event.series_id) return { status: "success" };
  const admin = createAdminClient();
  const seriesId = event.series_id;
  const { error } = await admin.from("events").update({ series_id: null }).eq("id", event.id);
  if (error) return { status: "error", message: "Nie udało się odłączyć wydarzenia." };
  const { count } = await admin
    .from("events")
    .select("id", { count: "exact", head: true })
    .eq("series_id", seriesId);
  if ((count ?? 0) === 0) {
    await admin.from("event_series").delete().eq("id", seriesId).eq("organization_id", event.organization_id);
  }
  revalidatePath(`/admin/events/${eventId}/edycje`);
  revalidatePath("/admin");
  return { status: "success", message: "Wydarzenie odłączone od serii." };
}

async function copySessionQuestionSettings(
  admin: ReturnType<typeof createAdminClient>,
  source: { id: string; starts_at: string | null },
  newId: string,
  newStartsIso: string,
): Promise<void> {
  if (!source.starts_at) return;
  const { data: off } = await admin
    .from("sessions")
    .select("title, starts_at")
    .eq("event_id", source.id)
    .eq("questions_enabled", false);
  if (!off?.length) return;
  const offsetMs = new Date(newStartsIso).getTime() - new Date(source.starts_at).getTime();
  const { data: copies } = await admin.from("sessions").select("id, title, starts_at").eq("event_id", newId);
  const ids = matchShiftedSessions(off, copies ?? [], offsetMs);
  if (ids.length) await admin.from("sessions").update({ questions_enabled: false }).in("id", ids);
}

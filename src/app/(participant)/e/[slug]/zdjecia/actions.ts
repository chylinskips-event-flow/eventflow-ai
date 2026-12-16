"use server";

import { revalidatePath } from "next/cache";
import { photoDownloadName } from "@/lib/gallery-core";
import {
  getParticipantPhotoUrl,
  listParticipantPhotos,
  reportPhoto,
  resolveParticipantGallery,
  setPhotoTag,
  type ParticipantPhotoPage,
  type ReportResult,
} from "@/lib/gallery-participant";
import { isTransientDbError, TRANSIENT_MESSAGE } from "@/lib/db-errors";

// BEZPIECZEŃSTWO: uczestnik i event WYŁĄCZNIE z resolveParticipantGallery(slug) (cookie) —
// z przeglądarki przychodzi tylko identyfikator zdjęcia. Każda akcja sprawdza dostęp od nowa
// (check-in, publikacja, plan), więc cofnięcie publikacji działa od razu.

const NO_ACCESS = "Galeria jest niedostępna. Odśwież stronę.";

async function openContext(slug: string) {
  const ctx = await resolveParticipantGallery(String(slug ?? ""));
  return ctx.state === "open" ? ctx : null;
}

/**
 * Chwilowy błąd bazy (sesja, ustawienia galerii, zdjęcia) nie wychodzi do klienta jako wyjątek
 * ani jako „Galeria jest niedostępna”: zwracamy `fallback` (komunikat „spróbuj ponownie”
 * albo — dla akcji zwracających adres/flagę — null/false, które klient pokazuje jako niepowodzenie).
 */
async function guard<T>(fallback: T, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (!isTransientDbError(e)) throw e;
    console.error(`[gallery] ${e.message}`);
    return fallback;
  }
}

export async function loadParticipantPhotos(
  slug: string,
  opts: { mine?: boolean; cursor?: string | null },
): Promise<{ ok: true; page: ParticipantPhotoPage } | { ok: false; error: string }> {
  return guard<{ ok: true; page: ParticipantPhotoPage } | { ok: false; error: string }>(
    { ok: false, error: TRANSIENT_MESSAGE },
    async () => {
      const ctx = await openContext(slug);
      if (!ctx) return { ok: false, error: NO_ACCESS };
      const page = await listParticipantPhotos(ctx.event.id, ctx.attendee.id, {
        mine: opts?.mine === true,
        cursor: typeof opts?.cursor === "string" ? opts.cursor : null,
      });
      return { ok: true, page };
    },
  );
}

/** Podgląd pełnoekranowy: wersja display, adres ważny 15 min. */
export async function getParticipantPhotoView(slug: string, photoId: string): Promise<string | null> {
  return guard(null, async () => {
    const ctx = await openContext(slug);
    if (!ctx) return null;
    return getParticipantPhotoUrl(ctx.event.id, photoId, "view");
  });
}

/** Pobranie: wersja display (ze znakiem wodnym), adres ważny 60 s, z nazwą pliku. */
export async function getParticipantPhotoDownload(slug: string, photoId: string): Promise<string | null> {
  return guard(null, async () => {
    const ctx = await openContext(slug);
    if (!ctx) return null;
    return getParticipantPhotoUrl(ctx.event.id, photoId, "download", photoDownloadName(ctx.event.slug, String(photoId)));
  });
}

export async function toggleParticipantPhotoTag(slug: string, photoId: string, on: boolean): Promise<boolean> {
  return guard(false, async () => {
    const ctx = await openContext(slug);
    if (!ctx) return false;
    return setPhotoTag(ctx.event.id, ctx.attendee.id, photoId, on === true);
  });
}

export async function reportParticipantPhoto(
  slug: string,
  photoId: string,
  kind: string,
  message: string,
): Promise<ReportResult> {
  return guard<ReportResult>({ ok: false, error: TRANSIENT_MESSAGE }, async () => {
    const ctx = await openContext(slug);
    if (!ctx) return { ok: false, error: NO_ACCESS };
    const res = await reportPhoto(ctx.event.id, ctx.attendee.id, photoId, kind, message);
    if (res.ok) {
      revalidatePath(`/e/${ctx.event.slug}/zdjecia`);
      revalidatePath(`/admin/events/${ctx.event.id}/gallery`);
    }
    return res;
  });
}

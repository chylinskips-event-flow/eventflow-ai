// Mail do uczestników przy premierze etapu (program, partnerzy) — wysyłka partiami po stronie serwera.
// Wzorzec jak przy biletach (guest-import.ts): wiersz w attendee_stage_notices zajmowany przed
// wysyłką, po błędzie zwalniany; partie po 10 z przerwą (Resend: 2 maile na sekundę).

import type { Event } from "@/lib/events";
import { isPartnersVisible, isProgramVisible, type PremiereKind } from "@/lib/event-stages";
import { createAdminClient } from "@/lib/supabase/admin";
import { dedupeById, fetchAllRows } from "@/lib/paginate";
import { sendAppEmail } from "@/lib/email/send";
import { loadEmailLogo, logoAttachments } from "@/lib/email/logo";
import { buildAttendeeAccessUrl } from "@/lib/email/attendee-access-link";
import { buildStageNoticeEmail, STAGE_NOTICE_NOTE_MAX } from "@/lib/email/stage-notice";
import { noticeQueue, summarizeNotices, type StageNoticeSummary } from "@/lib/stage-notice-core";

export const STAGE_NOTICE_BATCH_SIZE = 10;
const SEND_PAUSE_MS = 600;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Recipient = { id: string; email: string | null; first_name: string | null; qr_code_token: string; created_at: string };
type Db = ReturnType<typeof createAdminClient>;
type Run = { started_at: string; note: string | null };

/**
 * Mail o premierze ma sens tylko, gdy uczestnicy widzą treść: wydarzenie opublikowane (albo trwa)
 * i etap pokazany. Sprawdzane przy starcie i przy każdej partii (etap mógł zostać ukryty w innej karcie).
 */
export function stageNoticeBlocker(event: Event, kind: PremiereKind): string | null {
  if (event.status !== "published" && event.status !== "live") {
    return "Maile o premierze można wysyłać tylko w opublikowanym wydarzeniu.";
  }
  const visible = kind === "program" ? isProgramVisible(event) : isPartnersVisible(event);
  return visible ? null : "Etap jest ukryty przed uczestnikami. Pokaż go, zanim wyślesz mail.";
}

function readApproved(db: Db, eventId: string) {
  return fetchAllRows<Recipient>((from, to) =>
    db
      .from("attendees")
      .select("id, email, first_name, qr_code_token, created_at")
      .eq("event_id", eventId)
      .eq("status", "approved")
      .order("id")
      .range(from, to),
  );
}

async function readNotified(db: Db, eventId: string, kind: PremiereKind) {
  const { data, error } = await fetchAllRows<{ attendee_id: string }>((from, to) =>
    db
      .from("attendee_stage_notices")
      .select("attendee_id")
      .eq("event_id", eventId)
      .eq("kind", kind)
      .order("attendee_id")
      .range(from, to),
  );
  return error ? null : new Set(data.map((n) => n.attendee_id));
}

async function readRuns(db: Db, eventId: string): Promise<Map<string, Run> | null> {
  const { data, error } = await db.from("stage_notice_runs").select("kind, started_at, note").eq("event_id", eventId);
  if (error) return null;
  return new Map((data ?? []).map((r) => [r.kind as string, { started_at: r.started_at, note: r.note }]));
}

/**
 * Stan wysyłki dla panelu (lista uczestników czytana raz dla wszystkich etapów). Pusty wynik —
 * błąd odczytu albo brak tabel (migracja nieuruchomiona): panel działa wtedy bez maili.
 */
export async function getStageNoticeSummaries(
  event: Event,
  kinds: PremiereKind[],
): Promise<Partial<Record<PremiereKind, StageNoticeSummary>>> {
  if (kinds.length === 0) return {};
  const db = createAdminClient();
  const [approved, runs] = await Promise.all([readApproved(db, event.id), readRuns(db, event.id)]);
  if (approved.error || !runs) return {};
  const attendees = dedupeById(approved.data);
  const out: Partial<Record<PremiereKind, StageNoticeSummary>> = {};
  await Promise.all(
    kinds.map(async (kind) => {
      const notified = await readNotified(db, event.id, kind);
      if (notified) out[kind] = summarizeNotices(attendees, notified, runs.get(kind)?.started_at ?? null);
    }),
  );
  return out;
}

/**
 * Start wysyłki (pierwszy albo po ponownej premierze): granica kolejki = teraz, więc mail dostaną też
 * osoby zapisane, gdy etap był ukryty. Dopisek: nowy, jeśli podany; inaczej poprzedni.
 * Upsert jednego wiersza — równoległe starty różnych etapów się nie nadpisują.
 */
export async function startStageNotice(event: Event, kind: PremiereKind, note: string | null): Promise<boolean> {
  const db = createAdminClient();
  const trimmed = note?.trim().slice(0, STAGE_NOTICE_NOTE_MAX) || null;
  const row: Record<string, unknown> = { event_id: event.id, kind, started_at: new Date().toISOString() };
  if (trimmed) row.note = trimmed;
  const { error } = await db.from("stage_notice_runs").upsert(row, { onConflict: "event_id,kind" });
  if (error) {
    console.error("[stage-notice] start failed", JSON.stringify({ code: error.code }));
    return false;
  }
  return true;
}

export type StageNoticeBatchResult = {
  sent: number;
  /** Osoby, do których wysyłka się nie udała (klient pomija je w kolejnych partiach). */
  failed: string[];
  /** Zajęte w tej chwili przez inną kartę — nie błąd, kolejka idzie dalej. */
  skipped: number;
  /** Ilu zostało w kolejce, bez pominiętych (`skipIds`). */
  remaining: number;
  /** Wysyłka zatrzymana (etap ukryty, wydarzenie nieopublikowane, brak startu). */
  stopped?: string;
};

/** Jedna partia maili. `skipIds` — osoby, do których wysyłka w tym przebiegu już się nie udała. */
export async function sendStageNoticeBatch(
  event: Event,
  kind: PremiereKind,
  origin: string,
  skipIds: string[],
): Promise<StageNoticeBatchResult> {
  const empty = { sent: 0, failed: [], skipped: 0, remaining: 0 };
  const blocker = stageNoticeBlocker(event, kind);
  if (blocker) return { ...empty, stopped: blocker };

  const db = createAdminClient();
  const [approved, notified, runs] = await Promise.all([
    readApproved(db, event.id),
    readNotified(db, event.id, kind),
    readRuns(db, event.id),
  ]);
  if (approved.error || !notified || !runs) throw new Error("stage notice queue read failed");
  const run = runs.get(kind);
  if (!run) return { ...empty, stopped: "Wysyłka nie została rozpoczęta." };

  const skip = new Set(skipIds);
  const queue = noticeQueue(dedupeById(approved.data), notified, run.started_at).filter((a) => !skip.has(a.id));
  const batch = queue.slice(0, STAGE_NOTICE_BATCH_SIZE);
  const brand = batch.length > 0 ? await loadEmailLogo(event.logo_url, event.name) : null;
  const failed: string[] = [];
  let sent = 0;
  let skipped = 0;

  for (const [i, attendee] of batch.entries()) {
    if (i > 0) await wait(SEND_PAUSE_MS);
    // Zajęcie przed wysyłką: konflikt klucza = inna karta właśnie wysyła do tej osoby.
    const { data: claimed, error: claimError } = await db
      .from("attendee_stage_notices")
      .upsert({ attendee_id: attendee.id, event_id: event.id, kind }, { onConflict: "attendee_id,kind", ignoreDuplicates: true })
      .select("attendee_id");
    if (claimError) {
      console.error("[stage-notice] claim failed", JSON.stringify({ code: claimError.code }));
      failed.push(attendee.id);
      continue;
    }
    if (!claimed?.length) {
      skipped++;
      continue;
    }

    try {
      const { subject, html } = buildStageNoticeEmail({
        kind,
        firstName: attendee.first_name,
        eventName: event.name,
        accessUrl: buildAttendeeAccessUrl(event.slug, attendee.qr_code_token, origin),
        note: run.note,
        accentColor: event.primary_color,
        logo: brand?.logo,
      });
      await sendAppEmail({ to: attendee.email!, subject, html, eventId: event.id, attachments: logoAttachments(brand) });
      sent++;
    } catch (error) {
      // Bez adresu i treści w logach — tylko rodzaj błędu.
      console.error("[stage-notice] email failed:", error instanceof Error ? error.name : "unknown");
      await releaseClaim(db, attendee.id, kind);
      failed.push(attendee.id);
    }
  }

  return { sent, failed, skipped, remaining: Math.max(0, queue.length - sent - skipped - failed.length) };
}

/** Zwolnienie zajęcia po nieudanej wysyłce (z jedną ponowną próbą), żeby osoba wróciła do kolejki. */
async function releaseClaim(db: Db, attendeeId: string, kind: PremiereKind): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error } = await db.from("attendee_stage_notices").delete().eq("attendee_id", attendeeId).eq("kind", kind);
    if (!error) return;
    console.error("[stage-notice] release failed", JSON.stringify({ code: error.code, attempt }));
  }
}

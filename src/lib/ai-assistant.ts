// Asystent AI organizatora — dane wydarzenia z bazy i rozmowa z modelem (strumieniowo).
// Tylko serwer. Asystent niczego nie zapisuje: zapytania do bazy są wyłącznie odczytem.

import Anthropic from "@anthropic-ai/sdk";
import type { BetaFallbackParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { Event } from "@/lib/events";
import { createAdminClient } from "@/lib/supabase/admin";
import { computeChecklist } from "@/lib/event-checklist";
import { createRateLimiter } from "@/lib/api-core";
import {
  ASSISTANT_SYSTEM_PROMPT,
  REFUSAL_MESSAGE,
  buildEventContext,
  type AssistantMessage,
  type AssistantStreamEvent,
  type EventSnapshot,
} from "@/lib/ai-assistant-core";

export const ASSISTANT_MODEL = "claude-opus-5-5";

/** Czy na tej instalacji jest klucz do modelu. */
export function assistantConfigured(): boolean {
  const key = process.env.ANTHROPIC_API_KEY;
  return !!key;
}

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  client ??= new Anthropic(); // ANTHROPIC_API_KEY ze środowiska
  return client;
}

/** Limit wiadomości do asystenta na użytkownika (okno minutowe, pamięć instancji). */
export const assistantRateLimit = createRateLimiter(10);

/** Odczyt danych wydarzenia dla asystenta. Bez danych osobowych uczestników — tylko liczby. */
export async function loadEventSnapshot(event: Event, publicUrl: string): Promise<EventSnapshot> {
  const admin = createAdminClient();
  const attendees = (filter?: "approved" | "pending" | "checked_in") => {
    const q = admin.from("attendees").select("id", { count: "exact", head: true }).eq("event_id", event.id);
    if (filter === "approved") return q.eq("status", "approved");
    if (filter === "pending") return q.eq("status", "pending");
    if (filter === "checked_in") return q.not("checked_in_at", "is", null);
    return q;
  };

  const [sections, sessions, speakers, tickets, partners, total, approved, pending, checkedIn] = await Promise.all([
    admin.from("event_content_sections").select("title, body").eq("event_id", event.id).order("position"),
    admin
      .from("sessions")
      .select("title, starts_at, ends_at, room, track, session_speakers(position, speakers(first_name, last_name))")
      .eq("event_id", event.id)
      .order("starts_at", { ascending: true, nullsFirst: false }),
    admin.from("speakers").select("first_name, last_name, company").eq("event_id", event.id).order("last_name"),
    admin
      .from("ticket_types")
      .select("name, price, currency, quantity_total, quantity_sold, enabled, sales_end")
      .eq("event_id", event.id)
      .order("position"),
    admin.from("partners").select("name, tier").eq("event_id", event.id).order("name"),
    attendees(),
    attendees("approved"),
    attendees("pending"),
    attendees("checked_in"),
  ]);

  const fullName = (p: { first_name: string | null; last_name: string | null } | null) =>
    [p?.first_name, p?.last_name].filter(Boolean).join(" ").trim();

  type SessionRow = {
    title: string;
    starts_at: string | null;
    ends_at: string | null;
    room: string | null;
    track: string | null;
    session_speakers: { position: number | null; speakers: { first_name: string | null; last_name: string | null } | null }[] | null;
  };

  const sessionRows = (sessions.data ?? []) as unknown as SessionRow[];
  const speakerRows = speakers.data ?? [];
  const ticketRows = tickets.data ?? [];
  const partnerRows = partners.data ?? [];

  const checklist = computeChecklist({
    eventId: event.id,
    status: event.status,
    startsAt: event.starts_at,
    endsAt: event.ends_at,
    location: event.location,
    logoUrl: event.logo_url,
    primaryColor: event.primary_color,
    registrationOpen: event.registration_open,
    ticketTypes: ticketRows.length,
    sessions: sessionRows.length,
    speakers: speakerRows.length,
    partners: partnerRows.length,
    publicUrl,
  });

  return {
    name: event.name,
    status: event.status,
    startsAt: event.starts_at,
    endsAt: event.ends_at,
    timezone: event.timezone,
    location: event.location,
    eventType: event.event_type,
    registrationOpen: event.registration_open,
    requiresApproval: event.requires_approval,
    publicUrl,
    descriptionSections: (sections.data ?? []).map((s) => ({ title: s.title ?? "", body: s.body ?? "" })),
    sessions: sessionRows.map((s) => ({
      title: s.title,
      startsAt: s.starts_at,
      endsAt: s.ends_at,
      room: s.room,
      track: s.track,
      speakers: [...(s.session_speakers ?? [])]
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
        .map((ss) => fullName(ss.speakers))
        .filter(Boolean),
    })),
    speakers: speakerRows.map((s) => ({ name: fullName(s) || "(bez nazwiska)", company: s.company })),
    tickets: ticketRows.map((t) => ({
      name: t.name,
      price: t.price,
      currency: t.currency,
      total: t.quantity_total,
      sold: t.quantity_sold,
      enabled: t.enabled,
      salesEnd: t.sales_end,
    })),
    attendees: {
      total: total.count ?? 0,
      approved: approved.count ?? 0,
      pending: pending.count ?? 0,
      checkedIn: checkedIn.count ?? 0,
    },
    partners: partnerRows.map((p) => ({ name: p.name, tier: p.tier })),
    checklistMissing: checklist.steps
      .filter((s) => !s.done)
      .map((s) => `${s.title}${s.optional ? " (opcjonalnie)" : ""}: ${s.description}`),
  };
}

/**
 * Odpowiedź asystenta jako strumień zdarzeń. Model z adaptacyjnym myśleniem i niskim nakładem
 * (czat ma odpowiadać szybko); przy odmowie z powodów zasad serwer sam ponawia na modelu
 * zapasowym (fallbacks: "default"). Instrukcja i dane wydarzenia są w cache'owanym prompcie.
 */
export async function* streamAssistantReply(
  snapshot: EventSnapshot,
  messages: AssistantMessage[],
  signal?: AbortSignal,
): AsyncGenerator<AssistantStreamEvent> {
  try {
    const stream = anthropic().beta.messages.stream(
      {
        model: ASSISTANT_MODEL,
        max_tokens: 8000,
        betas: ["server-side-fallback-2026-07-01"],
        // Forma "default" (zalecana) — typy SDK znają jeszcze tylko tablicę.
        fallbacks: "default" as unknown as BetaFallbackParam[],
        output_config: { effort: "low" },
        system: [
          { type: "text", text: ASSISTANT_SYSTEM_PROMPT },
          {
            type: "text",
            text: `# Dane wydarzenia\n\n${buildEventContext(snapshot)}`,
            cache_control: { type: "ephemeral" },
          },
        ],
        messages,
      },
      { signal },
    );

    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        yield { type: "text", text: event.delta.text };
      }
    }

    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal") {
      yield { type: "refusal", message: REFUSAL_MESSAGE };
      return;
    }
    yield { type: "done", truncated: final.stop_reason === "max_tokens" };
  } catch (error) {
    if (signal?.aborted) return;
    console.error("[ai-assistant] stream failed", error);
    const status = error instanceof Anthropic.APIError ? error.status : undefined;
    yield {
      type: "error",
      message:
        status === 429 || status === 529
          ? "Asystent jest teraz przeciążony. Spróbuj za chwilę."
          : "Nie udało się uzyskać odpowiedzi. Spróbuj ponownie.",
    };
  }
}

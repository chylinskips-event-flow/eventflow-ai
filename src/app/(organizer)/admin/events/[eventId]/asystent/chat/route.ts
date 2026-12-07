export const runtime = "nodejs";
export const maxDuration = 120;

import { headers } from "next/headers";
import { getOwnEvent } from "@/lib/events";
import { featureGate } from "@/lib/entitlements";
import { buildEventApexUrl } from "@/lib/event-url";
import { getOrigin } from "@/lib/request-origin";
import { createClient } from "@/lib/supabase/server";
import { DAILY_LIMITS, consumeDailyUsage } from "@/lib/usage-limits";
import { parseAssistantRequest, type AssistantStreamEvent } from "@/lib/ai-assistant-core";
import { assistantConfigured, assistantRateLimit, loadEventSnapshot, streamAssistantReply } from "@/lib/ai-assistant";

const json = (status: number, message: string) =>
  Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });

/** Czat asystenta AI: rozmowa z przeglądarki → odpowiedź strumieniowo (NDJSON). Tylko odczyt danych. */
export async function POST(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await getOwnEvent(eventId);
  if (!event) return json(404, "Nie znaleziono wydarzenia.");

  const gate = await featureGate(event.organization_id, "ai_support");
  if (!gate.ok) return json(403, gate.message);
  if (!assistantConfigured()) return json(503, "Asystent AI nie jest jeszcze włączony.");

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const limited = assistantRateLimit(user?.id ?? event.organization_id);
  if (!limited.ok) return json(429, `Za dużo wiadomości naraz. Spróbuj za ${limited.retryAfter} s.`);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, "Nieprawidłowe zapytanie.");
  }
  const parsed = parseAssistantRequest(body);
  if (!parsed.ok) return json(400, parsed.message);
  // Dzienny limit liczymy dopiero dla poprawnego zapytania (błędne nie zużywają puli).
  if (!(await consumeDailyUsage(event.organization_id, "ai_assistant"))) {
    return json(429, `Wykorzystano dzienny limit ${DAILY_LIMITS.ai_assistant} wiadomości do asystenta w tej organizacji. Spróbuj jutro.`);
  }

  const origin = getOrigin(await headers());
  const snapshot = await loadEventSnapshot(event, buildEventApexUrl(event.slug, origin));

  const encoder = new TextEncoder();
  const replies = streamAssistantReply(snapshot, parsed.messages, request.signal);
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await replies.next();
      if (done) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(`${JSON.stringify(value satisfies AssistantStreamEvent)}\n`));
    },
    async cancel() {
      await replies.return(undefined);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}

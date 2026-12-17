// Stan sesji na żywo dla zalogowanego uczestnika (pytania, głosy, ankieta) jako JSON.
// Strona sesji odpytuje tę trasę co ok. 10 s zamiast router.refresh() całej strony.
// Uczestnik zawsze z cookie (świeżo), dane wspólne sali z krótkiego cache (engagement-live.ts), a jego
// głosy i odpowiedź w ankiecie jednym wywołaniem bazy (readMySessionState).
// ETag z treści (bez chwili odczytu): gdy nic się nie zmieniło, 304 bez ciała i tylko nowe `asOf` w nagłówku.
import { createHash } from "node:crypto";
import { getCurrentAttendee } from "@/lib/attendee-session";
import { buildParticipantEngagement, readMySessionState } from "@/lib/engagement";
import { getSessionLiveCached } from "@/lib/engagement-live";
import { canAskQuestions, canRateSession } from "@/lib/engagement-core";
import { SNAPSHOT_AS_OF_HEADER, etagMatches, type LiveSnapshot } from "@/lib/engagement-live-core";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Odpowiedź zależy od cookie uczestnika — nie może trafić do żadnego wspólnego cache po drodze.
const NO_STORE = { "Cache-Control": "private, no-store" };

function status(code: number, error: string) {
  return Response.json({ error }, { status: code, headers: NO_STORE });
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string; sessionId: string }> }) {
  const { slug, sessionId } = await params;
  if (!UUID.test(sessionId)) return status(404, "not_found");

  try {
    // Wspólny stan sali nie zależy od uczestnika — startuje razem z odczytem cookie (jeden krok sieciowy mniej).
    // Bez cookie wynik przepada (wspólny cache, tani); jego błąd liczy się dopiero po sprawdzeniu uczestnika.
    const livePromise = getSessionLiveCached(slug, sessionId);
    livePromise.catch(() => {});
    const attendee = await getCurrentAttendee(slug);
    if (!attendee) return status(401, "unauthorized");
    const { access, shared } = await livePromise;
    if (!access || !shared || access.event.id !== attendee.event_id || !access.liveQa) {
      return status(404, "not_found");
    }
    // Głosy i odpowiedź w ankiecie (ze wspólnego stanu) jednym wywołaniem bazy; uczestnik tylko z cookie.
    const mine = await readMySessionState(sessionId, attendee.id, shared.poll?.id ?? null, { withFeedback: false });
    const { myFeedback, ...engagement } = buildParticipantEngagement(shared, { ...mine, myFeedback: null }, attendee.id);
    void myFeedback;
    const body: LiveSnapshot = {
      ...engagement,
      flags: {
        canAsk: canAskQuestions(access.event.status),
        canRate: canRateSession(access.session, access.event.status, new Date()),
        questionsEnabled: access.session.questions_enabled,
      },
      // Rytm odświeżania z bieżących danych (wspólny cache sali, bez dodatkowego odczytu): karta otwarta
      // przed startem wydarzenia przechodzi na częste odświeżanie po przełączeniu na „live”, a przesunięcie
      // sesji też dociera. Jest w treści, więc jego zmiana zmienia ETag.
      window: {
        eventLive: access.event.status === "live",
        startsAt: access.session.starts_at,
        endsAt: access.session.ends_at,
      },
    };
    // Treść bez asOf: wspólny cache odświeża się co kilka sekund, a sama nowa chwila odczytu to nie zmiana.
    const { asOf, ...content } = body;
    const json = JSON.stringify(content);
    const etag = `"${createHash("sha1").update(json).digest("base64url")}"`;
    const headers = { ...NO_STORE, ETag: etag, [SNAPSHOT_AS_OF_HEADER]: asOf };
    if (etagMatches(request.headers.get("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers });
    }
    return Response.json(body, { headers });
  } catch {
    // Chwilowy błąd bazy: klient zostaje przy tym, co pokazuje, i spróbuje później.
    console.error("[engagement] live state failed");
    return status(503, "unavailable");
  }
}

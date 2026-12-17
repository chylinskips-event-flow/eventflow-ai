// Obsługa żądania stanu obecności, wspólna dla /api/staff-presence (panel organizatora i link obsługi
// na domenie platformy) i /e/{slug}/staff-presence (link obsługi także pod subdomeną i własną domeną).

import { NextResponse } from "next/server";
import { isTransientDbError } from "@/lib/db-errors";
import { loadStaffPresence } from "@/lib/staff-presence";
import { parsePresenceRequest } from "@/lib/staff-presence-shared";

/** Treść żądania to kilka krótkich pól — większa jest odrzucana bez parsowania. */
const MAX_BODY = 2048;

function reply(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function handleStaffPresencePost(
  request: Request,
  opts: { tokenOnly?: boolean } = {},
): Promise<Response> {
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return reply({ ok: false, error: "bad_request" }, 400);
  }
  if (raw.length > MAX_BODY) return reply({ ok: false, error: "bad_request" }, 400);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply({ ok: false, error: "bad_request" }, 400);
  }
  const req = parsePresenceRequest(body);
  if (!req) return reply({ ok: false, error: "bad_request" }, 400);
  // Trasa w ścieżce wydarzenia obsługuje tylko linki obsługi (token), nie sesję organizatora.
  if (opts.tokenOnly && !("token" in req)) return reply({ ok: false, error: "bad_request" }, 400);

  try {
    const result = await loadStaffPresence(req);
    if (!result.ok && result.error === "forbidden") return reply(result, 403);
    return reply(result, 200);
  } catch (e) {
    // Tylko kod błędu — bez tokenu i identyfikatorów z żądania.
    const code = isTransientDbError(e) ? e.code || "db" : "error";
    console.warn("[staff-presence] failed", JSON.stringify({ scope: req.scope, code }));
    return reply({ ok: false, error: "unavailable" }, 503);
  }
}

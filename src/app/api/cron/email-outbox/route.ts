import { NextResponse, type NextRequest } from "next/server";
import { processOutbox } from "@/lib/email/outbox";

// Ręczny drenaż kolejki maili (email_outbox): do wywołania przez zewnętrzny harmonogram albo
// ręcznie, z nagłówkiem Authorization: Bearer <CRON_SECRET>. Bez wpisu w vercel.json — limit
// zadań cyklicznych w Vercel jest wyczerpany (zaległe dosyła też dzienny cancel-pending-orders).
// Resend wymaga Node (nie Edge); nagłówek autoryzacji czyni trasę dynamiczną.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const authorized =
    Boolean(secret) &&
    request.headers.get("authorization") === `Bearer ${secret}`;

  if (!authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Budżet poniżej maxDuration: pojedyncza wysyłka ma limit czasu i ponowienia (send.ts).
  return NextResponse.json(await processOutbox({ limit: 50, budgetMs: 25_000 }));
}

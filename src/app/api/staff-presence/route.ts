import { handleStaffPresencePost } from "@/lib/staff-presence-handler";

// Stan obecności dla paneli obsługi (recepcja, posiłki, dodatkowe wejścia), odpytywany co 20 s.
// Zwykła trasa zamiast akcji serwera: akcje Next wykonuje po kolei, więc odpytywanie blokowałoby
// skan i meldowanie. Link obsługi (token) działa bez logowania; panel organizatora — z sesją
// i tymi samymi uprawnieniami co jego akcje. Odpowiedź zawsze świeża (no-store).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleStaffPresencePost(request);
}

import { handleStaffPresencePost } from "@/lib/staff-presence-handler";

// Stan obecności dla linków obsługi (recepcja, posiłki, wejścia) w ścieżce wydarzenia — działa pod
// adresem platformy, subdomeną i własną domeną (middleware przepisuje je na /e/{slug}/…). Tylko token:
// wydarzenie wynika z tokenu, slug w adresie nie ma znaczenia dla uprawnień.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleStaffPresencePost(request, { tokenOnly: true });
}

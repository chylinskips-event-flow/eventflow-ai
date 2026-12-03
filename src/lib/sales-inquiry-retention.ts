import { createAdminClient } from "@/lib/supabase/admin";
import { inquiryRetentionCutoff } from "@/lib/sales-inquiry";

/**
 * Usuwa zapytania z /kontakt zamknięte ponad 12 miesięcy temu (status „closed”, handled_at = data
 * zamknięcia). Otwarte i „w kontakcie” zostają. Wywoływane z nocnego zadania porządkowego.
 * Błąd (np. brak tabeli) nie przerywa zadania — zwraca null i loguje.
 */
export async function purgeClosedInquiries(now: Date = new Date()): Promise<number | null> {
  const cutoff = inquiryRetentionCutoff(now).toISOString();
  const { data, error } = await createAdminClient()
    .from("sales_inquiries")
    .delete()
    .eq("status", "closed")
    .lt("handled_at", cutoff)
    .select("id");
  if (error) {
    console.error("[inquiry-retention] purge failed:", error.message);
    return null;
  }
  const deleted = data?.length ?? 0;
  if (deleted > 0) console.log(`[inquiry-retention] deleted=${deleted} closed before ${cutoff}`);
  return deleted;
}

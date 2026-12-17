/**
 * ⚠️ OSTRZEŻENIE — KLIENT SERVICE ROLE ⚠️
 *
 * Ten klient używa SUPABASE_SERVICE_ROLE_KEY i CAŁKOWICIE OMIJA Row Level Security (RLS).
 * Ma pełny dostęp administracyjny do bazy danych.
 *
 * - Może być używany WYŁĄCZNIE po stronie serwera: w Server Actions i Route Handlers.
 * - NIGDY nie importuj tego pliku w komponencie klienckim ("use client") ani w kodzie,
 *   który może trafić do bundla przeglądarki — wyciek service_role key = pełna
 *   kompromitacja bazy danych.
 * - Jeśli nie potrzebujesz pomijać RLS, użyj klienta z `server.ts` lub `client.ts`.
 */
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

function buildAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    },
  );
}

// Jedna instancja na proces (tworzona przy pierwszym użyciu). Klient service role nie ma
// sesji ani stanu użytkownika, więc współdzielenie go między żądaniami jest bezpieczne,
// a oszczędza tworzenia nowego klienta (z GoTrueClient) przy każdym wywołaniu.
let adminClient: ReturnType<typeof buildAdminClient> | null = null;

export function createAdminClient() {
  return (adminClient ??= buildAdminClient());
}

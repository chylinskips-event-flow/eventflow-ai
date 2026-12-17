import { describe, expect, it, vi } from "vitest";

// Klient service role jest tworzony raz na proces (przy pierwszym użyciu), nie przy każdym wywołaniu.

const createClient = vi.fn((url: string, key: string, opts: unknown) => ({ url, key, opts }));
vi.mock("@supabase/supabase-js", () => ({ createClient }));

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";

describe("createAdminClient", () => {
  it("nie tworzy klienta przy imporcie modułu", async () => {
    await import("../admin");
    expect(createClient).not.toHaveBeenCalled();
  });

  it("kolejne wywołania zwracają tę samą instancję, utworzoną raz z kluczem service role bez sesji", async () => {
    const { createAdminClient } = await import("../admin");
    const a = createAdminClient();
    const b = createAdminClient();
    expect(a).toBe(b);
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledWith("https://db.example", "service-key", {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
  });
});

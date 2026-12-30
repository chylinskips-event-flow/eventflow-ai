import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getEventTerms,
  TERMS_ACCEPTED_FIELD,
  TERMS_CHANGED_MESSAGE,
  TERMS_FINGERPRINT_FIELD,
  TERMS_NOT_ACCEPTED_MESSAGE,
} from "@/lib/no-show-core";

// Zapis na wydarzenie z opłatą za nieobecność albo danymi do faktury: walidacja w akcji, zapis przez
// register_attendee_with_terms (nigdy zwykłym insertem) i brak zapisu, gdy funkcja w bazie zawiedzie.

type Row = Record<string, unknown>;
const BASE = {
  id: "ev1",
  slug: "konf",
  requires_approval: false,
  status: "published",
  registration_open: true,
  deleted_at: null,
  timezone: "Europe/Warsaw",
  starts_at: "2099-05-13T07:00:00.000Z",
  ends_at: "2099-05-13T15:00:00.000Z",
};
const state = {
  event: {} as Row,
  rpc: { data: null as unknown, error: null as Row | null },
};
const inserts: Row[] = [];
const rpcCalls: { name: string; args: Row }[] = [];

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const b = {
        select: () => b,
        eq: () => b,
        is: () => b,
        maybeSingle: async () => ({ data: state.event, error: null }),
        insert: (row: Row) => (inserts.push(row), b),
        single: async () => ({ data: { id: "a1", qr_code_token: "qr-insert", check_in_token: "ci" }, error: null }),
      };
      return b;
    },
    rpc: async (name: string, args: Row) => {
      rpcCalls.push({ name, args });
      return state.rpc;
    },
  }),
}));
vi.mock("@/lib/tickets", () => ({ eventUsesTickets: async () => false, TICKETS_ONLY_MESSAGE: "bilety" }));
vi.mock("@/lib/entitlements", () => ({ ATTENDEE_LIMIT_MESSAGE: "limit", isAttendeeLimitReached: async () => false }));
const handleDuplicate = vi.fn<(p: { active?: unknown }) => Promise<string | null>>(async () => null);
vi.mock("@/lib/duplicate-registration", () => ({
  DUPLICATE_REGISTRATION_ERROR_MESSAGE: "duplikat-błąd",
  getActiveRegistration: async () => null,
  handleDuplicateRegistration: (p: { active?: unknown }) => handleDuplicate(p),
  isActiveEmailConflict: (e: { code?: string } | null) => e?.code === "23505",
}));
const rateLimit = vi.fn(async () => true);
vi.mock("@/lib/registration-rate-limit", () => ({
  checkRegistrationRateLimit: () => rateLimit(),
  REGISTRATION_RATE_LIMITED_MESSAGE: "za dużo",
}));
const queued: { kind: string; attendeeId: string }[] = [];
vi.mock("@/lib/email/outbox", () => ({
  queueAttendeeEmail: async (job: { kind: string; attendeeId: string }) => void queued.push(job),
}));
const cookieValues: string[] = [];
const deletedCookies: string[] = [];
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ origin: "https://eventro.pl" }),
  cookies: async () => ({
    has: (name: string) => name === "eventflow_cancel_ev1",
    delete: (name: string) => void deletedCookies.push(name),
    set: (_name: string, value: string) => void cookieValues.push(value),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

const { registerAttendee } = await import("../actions");
const { EVENT_OVER_MESSAGE } = await import("@/lib/register-form-event");

const INVOICE = {
  invoice_type: "company",
  invoice_name: "Testowa Sp. z o.o.",
  invoice_nip: "526-104-08-28",
  invoice_street: "Krucza 1",
  invoice_postal_code: "00-925",
  invoice_city: "Warszawa",
};

async function register(fields: Record<string, string> = {}) {
  const fd = new FormData();
  const all = { first_name: "Ania", last_name: "Nowak", email: "ania@example.com", gdpr_consent: "on", ...fields };
  for (const [k, v] of Object.entries(all)) fd.set(k, v);
  try {
    return await registerAttendee("ev1", "konf", { status: "idle" }, fd);
  } catch (e) {
    if ((e as Error).message === "NEXT_REDIRECT") return { status: "redirect" as const, url: (e as Error & { url: string }).url };
    throw e;
  }
}

const currentTerms = () => getEventTerms(state.event as Parameters<typeof getEventTerms>[0])!;
const accepted = () => ({ [TERMS_FINGERPRINT_FIELD]: currentTerms().fingerprint, [TERMS_ACCEPTED_FIELD]: "on" });

function expectNothingSaved() {
  expect(inserts).toHaveLength(0);
  expect(queued).toHaveLength(0);
  expect(cookieValues).toHaveLength(0);
}

beforeEach(() => {
  state.event = { ...BASE, no_show_fee_net: 25000, free_cancel_days: 3, registration_invoice: "required" };
  state.rpc = { data: { id: "a1", qr_code_token: "qr-rpc", check_in_token: "ci" }, error: null };
  inserts.length = 0;
  rpcCalls.length = 0;
  queued.length = 0;
  cookieValues.length = 0;
  deletedCookies.length = 0;
  handleDuplicate.mockReset();
  handleDuplicate.mockResolvedValue(null);
  rateLimit.mockClear();
});

describe("rejestracja — opłata za nieobecność i dane do faktury", () => {
  it("komplet danych: zapis przez register_attendee_with_terms z zaakceptowaną treścią i fakturą", async () => {
    const res = await register({ ...accepted(), ...INVOICE, embed: "1" });
    expect(res).toEqual({ status: "redirect", url: "/embed/konf/gotowe?name=Ania&status=approved" });
    expect(inserts).toHaveLength(0);
    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].name).toBe("register_attendee_with_terms");
    expect(rpcCalls[0].args).toMatchObject({
      p_event_id: "ev1",
      p_email: "ania@example.com",
      p_status: "approved",
      p_fee_net: 25000,
      p_currency: "PLN",
      p_free_cancel_until: currentTerms().freeCancelUntil,
      p_terms_text: currentTerms().text,
      p_invoice_data: { type: "company", name: "Testowa Sp. z o.o.", nip: "5261040828", email: "ania@example.com" },
    });
    expect(queued).toMatchObject([{ kind: "attendee_confirmation", attendeeId: "a1" }]);
    expect(cookieValues).toEqual(["qr-rpc"]);
    // Strona odwołania nie może dotyczyć rezerwacji z wcześniej otwartego linku.
    expect(deletedCookies).toEqual(["eventflow_cancel_ev1"]);
  });

  it("po zakończeniu wydarzenia: zapis odrzucony (bez opłaty zostaje jak dotąd)", async () => {
    Object.assign(state.event, { starts_at: "2020-05-13T07:00:00.000Z", ends_at: "2020-05-13T15:00:00.000Z" });
    expect(await register({ ...accepted(), ...INVOICE })).toMatchObject({ status: "error", message: EVENT_OVER_MESSAGE });
    expect(rpcCalls).toHaveLength(0);
    expectNothingSaved();
    Object.assign(state.event, { no_show_fee_net: null, registration_invoice: "off" });
    expect((await register()).status).toBe("redirect");
  });

  it("wydarzenie z zatwierdzaniem: status pending i mail o oczekiwaniu", async () => {
    state.event.requires_approval = true;
    expect((await register({ ...accepted(), ...INVOICE })).status).toBe("redirect");
    expect(rpcCalls[0].args.p_status).toBe("pending");
    expect(queued).toMatchObject([{ kind: "attendee_pending" }]);
  });

  it("bez zaznaczonej akceptacji: błąd kroku 1, nic nie zapisane, limit prób nietknięty", async () => {
    const res = await register({ [TERMS_FINGERPRINT_FIELD]: currentTerms().fingerprint, ...INVOICE });
    expect(res).toMatchObject({ status: "error", message: TERMS_NOT_ACCEPTED_MESSAGE, step: 1 });
    expect(res).not.toHaveProperty("termsChanged");
    expect(rpcCalls).toHaveLength(0);
    expect(rateLimit).not.toHaveBeenCalled();
    expectNothingSaved();
  });

  it("warunki zmienione po otwarciu formularza: aktualna treść do ponownej akceptacji, bez zapisu", async () => {
    const old = accepted();
    state.event.no_show_fee_net = 30000;
    const res = await register({ ...old, ...INVOICE });
    expect(res).toMatchObject({
      status: "error",
      message: TERMS_CHANGED_MESSAGE,
      step: 1,
      termsChanged: true,
      current: { invoiceMode: "required", terms: { feeNet: 30000, fingerprint: currentTerms().fingerprint } },
    });
    expect(rpcCalls).toHaveLength(0);
    expectNothingSaved();
  });

  it("formularz otwarty przed włączeniem opłaty (bez skrótu warunków): warunki do pokazania", async () => {
    expect(await register(INVOICE)).toMatchObject({ termsChanged: true, current: { terms: { feeNet: 25000 } } });
    expectNothingSaved();
  });

  it("obowiązkowe dane do faktury: brak albo zły NIP → błąd kroku 2 (także bez invoice_requested)", async () => {
    expect(await register(accepted())).toMatchObject({ status: "error", step: 2, current: { invoiceMode: "required" } });
    expect(await register({ ...accepted(), ...INVOICE, invoice_nip: "1234563219" })).toMatchObject({
      status: "error",
      step: 2,
      message: "Nieprawidłowy NIP — sprawdź cyfry.",
    });
    expect(rpcCalls).toHaveLength(0);
    expectNothingSaved();
  });

  it("osoba prywatna: dane do faktury bez NIP-u", async () => {
    const res = await register({ ...accepted(), ...INVOICE, invoice_type: "person", invoice_name: "Ania Nowak", invoice_nip: "" });
    expect(res.status).toBe("redirect");
    expect(rpcCalls[0].args.p_invoice_data).toMatchObject({ type: "person", name: "Ania Nowak", nip: null });
  });

  it("dane opcjonalne: krok można pominąć, a po zaznaczeniu dane są sprawdzane", async () => {
    state.event.registration_invoice = "optional";
    expect((await register(accepted())).status).toBe("redirect");
    expect(rpcCalls[0].args).toMatchObject({ p_fee_net: 25000, p_invoice_data: null });
    expect(await register({ ...accepted(), invoice_requested: "on" })).toMatchObject({ status: "error", step: 2 });
  });

  it("same dane do faktury, bez opłaty: zapis z danymi, bez warunków", async () => {
    state.event.no_show_fee_net = null;
    expect((await register(INVOICE)).status).toBe("redirect");
    expect(rpcCalls[0].args).toMatchObject({ p_fee_net: null, p_terms_text: null, p_invoice_data: { nip: "5261040828" } });
  });

  it.each(["PGRST202", "57014"])("funkcja w bazie zawodzi (%s): komunikat, bez zwykłego zapisu, maila i cookie", async (code) => {
    state.rpc = { data: null, error: { code, message: "ania@example.com" } };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await register({ ...accepted(), ...INVOICE })).toEqual({
      status: "error",
      message: "Nie udało się zarejestrować. Spróbuj ponownie.",
    });
    expectNothingSaved();
    expect(JSON.stringify(log.mock.calls)).not.toContain("ania@example.com");
    log.mockRestore();
  });

  it("zajęty adres zgłoszony przez funkcję (23505): komunikat o duplikacie jak dotąd", async () => {
    state.rpc = { data: null, error: { code: "23505" } };
    handleDuplicate.mockResolvedValueOnce(null).mockResolvedValueOnce("jesteś już zapisana");
    expect(await register({ ...accepted(), ...INVOICE })).toEqual({ status: "already_registered", message: "jesteś już zapisana" });
    expectNothingSaved();
  });
});

describe("rejestracja — wydarzenie bez opłaty i danych do faktury", () => {
  it.each([
    ["ustawienia wyłączone", { no_show_fee_net: null, free_cancel_days: 3, registration_invoice: "off" }],
    ["baza bez kolumn", {}],
  ])("%s: dotychczasowy zapis, bez funkcji z warunkami", async (_name, settings) => {
    state.event = { ...BASE, ...settings };
    expect((await register()).status).toBe("redirect");
    expect(rpcCalls).toHaveLength(0);
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({ event_id: "ev1", email: "ania@example.com", status: "approved" });
    expect(cookieValues).toEqual(["qr-insert"]);
  });
});

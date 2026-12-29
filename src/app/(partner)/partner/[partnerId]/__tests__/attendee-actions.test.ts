import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDbMock } from "@/lib/__tests__/helpers/db-mock";

// Bilety partnera — akcje panelu partnera: autoryzacja (tylko własny partner), limit miejsc,
// duplikaty adresu (neutralny komunikat), usuwanie tylko niezameldowanych, zakres partner_id/event_id
// zawsze z kontekstu. Logika bazy (atomowość limitu) — migracja + e2e/tests/45-partner-attendees.spec.ts.

const db = createDbMock();
type RpcResult = { data: unknown; error: unknown };
const rpc = vi.fn<(fn: string, args: Record<string, unknown>) => Promise<RpcResult>>(async () => ({
  data: { result: "added", attendee_id: "att-1", used: 1, quota: 5 },
  error: null,
}));
const removeFiles = vi.fn(async () => ({ data: [], error: null }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ ...db.client, rpc, storage: { from: () => ({ remove: removeFiles }) } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/request-origin", () => ({ getOrigin: () => "https://test" }));
const limits = { plan: null as number | null, mailOk: true, partnerMailOk: true };
vi.mock("@/lib/entitlements", () => ({ getLimit: async () => limits.plan }));
const consume = vi.fn(async () => limits.mailOk);
const consumeKey = vi.fn<(org: string, key: string, limit: number) => Promise<boolean>>(async () => limits.partnerMailOk);
vi.mock("@/lib/usage-limits", () => ({
  consumeDailyUsage: (...a: unknown[]) => consume(...(a as [])),
  consumeDailyUsageKey: (org: string, key: string, limit: number) => consumeKey(org, key, limit),
}));
const queued = vi.fn<(job: Record<string, unknown>) => Promise<void>>(async () => {});
vi.mock("@/lib/email/outbox", () => ({ queueAttendeeEmail: (job: Record<string, unknown>) => queued(job) }));

const PARTNER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PARTNER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ATTENDEE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const partner = { quota: 5 as number | undefined };

// Zalogowany ma dostęp tylko do partnera A (getPartnerContext sprawdza partner_access).
vi.mock("@/lib/partner-portal", () => ({
  getPartnerContext: async (partnerId: string) =>
    partnerId === PARTNER_A
      ? {
          user: { id: "u1", email: "a@firma.pl" },
          accessId: "acc1",
          partner: { id: PARTNER_A, name: "Firma A", tier: "gold", ...(partner.quota === undefined ? {} : { attendee_quota: partner.quota }) },
          event: { id: "ev1", organization_id: "org1", name: "Targi", timezone: "Europe/Warsaw" },
        }
      : null,
}));

const { addPartnerAttendeeAction, addPartnerAttendeeListAction, removePartnerAttendeeAction, resendPartnerTicketAction } =
  await import("../attendee-actions");
const idle = { status: "idle" as const };

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}
const PERSON = { first_name: "Anna", last_name: "Nowak", email: "Anna@Firma.pl" };

beforeEach(() => {
  db.reset();
  rpc.mockClear();
  rpc.mockImplementation(async () => ({ data: { result: "added", attendee_id: "att-1", used: 1, quota: 5 }, error: null }));
  queued.mockClear();
  consume.mockClear();
  consumeKey.mockClear();
  removeFiles.mockClear();
  partner.quota = 5;
  limits.plan = null;
  limits.mailOk = true;
  limits.partnerMailOk = true;
});

describe("dodanie osoby — autoryzacja i zakres", () => {
  it("cudzy partner (podmieniony partnerId): brak dostępu, nic nie zapisane", async () => {
    const res = await addPartnerAttendeeAction(PARTNER_B, idle, form(PERSON));
    expect(res).toMatchObject({ status: "error", message: expect.stringMatching(/Brak dostępu/) });
    expect(rpc).not.toHaveBeenCalled();
    expect(db.writes()).toEqual([]);
  });

  it("partner i wydarzenie z kontekstu, nie z formularza; limit planu z aplikacji; bilet do kolejki", async () => {
    limits.plan = 300;
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form({ ...PERSON, partner_id: PARTNER_B, event_id: "evX" }));
    expect(res.status).toBe("success");
    expect(rpc).toHaveBeenCalledWith("add_partner_attendee", {
      p_partner_id: PARTNER_A,
      p_event_id: "ev1",
      p_first_name: "Anna",
      p_last_name: "Nowak",
      p_email: "anna@firma.pl",
      p_plan_limit: 300,
    });
    expect(consume).toHaveBeenCalledWith("org1", "partner_ticket_emails");
    expect(queued).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "attendee_confirmation",
        eventId: "ev1",
        attendeeId: "att-1",
        to: "anna@firma.pl",
        templateType: "registration_approved",
        partnerName: "Firma A",
        markTicketSent: true,
      }),
    );
  });

  it("niepoprawny formularz: bez zapisu", async () => {
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form({ first_name: "Anna", last_name: "", email: "x" }));
    expect(res.status).toBe("error");
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("dodanie osoby — limit i duplikaty", () => {
  it("limit 0: informacja, że organizator nie przydzielił miejsc (bez wywołania bazy)", async () => {
    partner.quota = 0;
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res).toEqual({ status: "error", message: expect.stringMatching(/nie przydzielił/) });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("baza bez migracji (brak attendee_quota): funkcja niedostępna", async () => {
    partner.quota = undefined;
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res).toEqual({ status: "error", message: expect.stringMatching(/nie są jeszcze dostępne/) });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("brak funkcji w bazie (PGRST202): funkcja niedostępna, bez maila", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res.message).toMatch(/nie są jeszcze dostępne/);
    expect(queued).not.toHaveBeenCalled();
  });

  it("limit partnera wyczerpany (quota): komunikat, bez maila", async () => {
    rpc.mockResolvedValueOnce({ data: { result: "quota", used: 5, quota: 5 }, error: null });
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res).toEqual({ status: "error", message: expect.stringMatching(/Wykorzystano wszystkie miejsca/) });
    expect(queued).not.toHaveBeenCalled();
    expect(consume).not.toHaveBeenCalled();
  });

  it("limit planu (plan_limit albo wyzwalacz P0001): komunikat o limicie uczestników", async () => {
    rpc.mockResolvedValueOnce({ data: { result: "plan_limit" }, error: null });
    expect((await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON))).message).toMatch(/limit uczestników/);
    rpc.mockResolvedValueOnce({ data: null, error: { code: "P0001" } });
    expect((await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON))).message).toMatch(/limit uczestników/);
  });

  it("adres zapisany inną drogą: neutralny komunikat (bez danych tej osoby)", async () => {
    rpc.mockResolvedValueOnce({ data: { result: "unavailable" }, error: null });
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res.message).toBe("Tej osoby nie można dodać. Jeśli jest już zapisana na wydarzenie, ma swój bilet.");
    expect(queued).not.toHaveBeenCalled();
  });

  it("ten sam adres drugi raz u tego samego partnera: „już na Twojej liście”", async () => {
    rpc.mockResolvedValueOnce({ data: { result: "already_yours" }, error: null });
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res.message).toBe("Ta osoba jest już na Twojej liście.");
  });

  it("wyczerpany dzienny limit maili: osoba dodana, bilet do ponownej wysyłki później", async () => {
    limits.mailOk = false;
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res).toMatchObject({ status: "success", message: expect.stringMatching(/limit maili/) });
    expect(queued).not.toHaveBeenCalled();
  });
});

describe("pełny limit — bez wyroczni, czy adres jest zapisany na wydarzenie", () => {
  it("pełny limit: adres zapisany inną drogą i nowy adres dają ten sam komunikat, bez pytania bazy", async () => {
    partner.quota = 1;
    db.results["attendees:select"] = () => ({ data: [{ id: "x1", email: "zz@firma.pl" }], error: null });
    // Gdyby baza została zapytana, adres zapisany inną drogą dałby „unavailable”.
    rpc.mockImplementation(async (_fn, args) => ({
      data: { result: args.p_email === "zapisana@firma.pl" ? "unavailable" : "quota" },
      error: null,
    }));
    const registered = await addPartnerAttendeeAction(PARTNER_A, idle, form({ ...PERSON, email: "zapisana@firma.pl" }));
    const fresh = await addPartnerAttendeeAction(PARTNER_A, idle, form({ ...PERSON, email: "nowa@firma.pl" }));
    expect(registered).toEqual(fresh);
    expect(fresh).toEqual({ status: "error", message: expect.stringMatching(/Wykorzystano wszystkie miejsca/) });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("pełny limit, adres z własnej listy: „już na Twojej liście”", async () => {
    partner.quota = 1;
    db.results["attendees:select"] = () => ({ data: [{ id: "x1", email: "anna@firma.pl" }], error: null });
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res.message).toBe("Ta osoba jest już na Twojej liście.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("limit zmniejszony poniżej liczby osób: też bez pytania bazy", async () => {
    partner.quota = 1;
    db.results["attendees:select"] = () => ({
      data: [{ id: "x1", email: "a@firma.pl" }, { id: "x2", email: "b@firma.pl" }],
      error: null,
    });
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res.message).toMatch(/Wykorzystano wszystkie miejsca/);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("limity maili z biletem — partner i adres (pętla „dodaj–usuń”)", () => {
  it("licznik partnera: osobny klucz z partner_id i limitem zależnym od limitu osób", async () => {
    partner.quota = 30;
    await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(consumeKey).toHaveBeenCalledWith("org1", `partner_ticket_emails:${PARTNER_A}`, 60);
    expect(consume).toHaveBeenCalledWith("org1", "partner_ticket_emails");
    expect(queued).toHaveBeenCalledTimes(1);
  });

  it("mały limit osób: dzienny limit maili partnera co najmniej 20", async () => {
    partner.quota = 1;
    await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(consumeKey).toHaveBeenCalledWith("org1", `partner_ticket_emails:${PARTNER_A}`, 20);
  });

  it("wyczerpany limit partnera: osoba dodana, bez maila i bez zużycia limitu organizacji", async () => {
    limits.partnerMailOk = false;
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res).toMatchObject({ status: "success", message: expect.stringMatching(/biletu nie wysłano/) });
    expect(queued).not.toHaveBeenCalled();
    expect(consume).not.toHaveBeenCalled();
  });

  it("ten sam adres dostał już 3 bilety partnera w dobę: bez maila i bez zużycia liczników", async () => {
    db.results["email_outbox:select"] = () => ({ data: null, error: null, count: 3 } as never);
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res.message).toMatch(/biletu nie wysłano/);
    expect(queued).not.toHaveBeenCalled();
    expect(consumeKey).not.toHaveBeenCalled();
    expect(consume).not.toHaveBeenCalled();
    const read = db.calls.find((c) => c.table === "email_outbox");
    expect(read?.filters).toEqual(
      expect.arrayContaining([
        ["event_id", "ev1"],
        ["payload->>to", "anna@firma.pl"],
        ["payload->>markTicketSent", "true"],
      ]),
    );
  });

  it("2 bilety na adres w dobę: wysyłka przechodzi", async () => {
    db.results["email_outbox:select"] = () => ({ data: null, error: null, count: 2 } as never);
    const res = await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(res.message).toBe("Dodano. Bilet z kodem QR wyślemy na podany adres.");
    expect(queued).toHaveBeenCalledTimes(1);
  });

  it("brak tabeli kolejki (stara baza): limit na adres nie blokuje", async () => {
    db.results["email_outbox:select"] = () => ({ data: null, error: { code: "42P01" } });
    await addPartnerAttendeeAction(PARTNER_A, idle, form(PERSON));
    expect(queued).toHaveBeenCalledTimes(1);
  });

  it("ponowna wysyłka też podlega limitowi na adres", async () => {
    db.results["attendees:select"] = () => ({
      data: { id: ATTENDEE, email: "anna@firma.pl", first_name: "Anna", status: "approved", ticket_sent_at: "2026-01-01T00:00:00Z" },
      error: null,
    });
    db.results["email_outbox:select"] = () => ({ data: null, error: null, count: 3 } as never);
    const res = await resendPartnerTicketAction(PARTNER_A, ATTENDEE);
    expect(res).toMatchObject({ status: "error", message: expect.stringMatching(/limit maili/) });
    expect(queued).not.toHaveBeenCalled();
  });
});

describe("lista osób", () => {
  const LIST = "Imię;Nazwisko;E-mail\nAnna;Nowak;anna@firma.pl\nJan;Kowal;jan@firma.pl\nOla;Lis;ola@firma.pl";

  it("więcej nowych osób niż wolnych miejsc: nic nie zapisane", async () => {
    partner.quota = 3;
    db.results["attendees:select"] = () => ({ data: [{ id: "x1", email: "zz@firma.pl" }], error: null });
    const res = await addPartnerAttendeeListAction(PARTNER_A, idle, form({ list: LIST }));
    expect(res).toMatchObject({ status: "error", message: expect.stringMatching(/zostało Ci 2 wolnych miejsc/) });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("osoby już na liście partnera nie zajmują miejsc; reszta dodana po kolei", async () => {
    partner.quota = 3;
    db.results["attendees:select"] = () => ({ data: [{ id: "x1", email: "anna@firma.pl" }], error: null });
    const res = await addPartnerAttendeeListAction(PARTNER_A, idle, form({ list: LIST }));
    expect(res.status).toBe("success");
    expect(res.message).toContain("Dodano: 2.");
    expect(res.message).toContain("Już na Twojej liście: 1.");
    expect(rpc).toHaveBeenCalledTimes(2);
    for (const [, args] of rpc.mock.calls) expect(args).toMatchObject({ p_partner_id: PARTNER_A, p_event_id: "ev1" });
  });

  it("limit wyczerpany w trakcie (równoległe dodanie): zatrzymanie z komunikatem", async () => {
    rpc
      .mockResolvedValueOnce({ data: { result: "added", attendee_id: "a1" }, error: null })
      .mockResolvedValueOnce({ data: { result: "quota" }, error: null });
    const res = await addPartnerAttendeeListAction(PARTNER_A, idle, form({ list: LIST }));
    expect(res.message).toContain("Dodano: 1.");
    expect(res.message).toMatch(/Wykorzystano wszystkie miejsca/);
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});

describe("usuwanie", () => {
  it("cudzy partner: brak dostępu, bez zapisu", async () => {
    const res = await removePartnerAttendeeAction(PARTNER_B, ATTENDEE);
    expect(res.status).toBe("error");
    expect(db.writes()).toEqual([]);
  });

  it("bez DELETE: warunkowy UPDATE na 'rejected' w zakresie partnera, wydarzenia, aktywnych i niezameldowanych", async () => {
    const res = await removePartnerAttendeeAction(PARTNER_A, ATTENDEE);
    expect(res.status).toBe("success");
    const writes = db.writes();
    // Dane osoby (zgody u innych partnerów, wiadomości, kontakty) nie znikają kaskadą FK.
    expect(writes.some((w) => w.op === "delete")).toBe(false);
    expect(writes).toHaveLength(1);
    const [upd] = writes;
    expect(upd).toMatchObject({ table: "attendees", op: "update", payload: { status: "rejected" } });
    expect(upd.filters).toEqual(
      expect.arrayContaining([
        ["id", ATTENDEE],
        ["partner_id", PARTNER_A],
        ["event_id", "ev1"],
        ["status", ["pending", "approved"]],
        ["checked_in_at", null],
      ]),
    );
    expect(removeFiles).not.toHaveBeenCalled();
  });

  it("zameldowana osoba: odmowa", async () => {
    db.results["attendees:update"] = () => ({ data: [], error: null });
    db.results["attendees:select"] = () => ({
      data: { id: ATTENDEE, checked_in_at: "2026-12-18T10:00:00Z", status: "approved" },
      error: null,
    });
    const res = await removePartnerAttendeeAction(PARTNER_A, ATTENDEE);
    expect(res).toEqual({ status: "error", message: expect.stringMatching(/zameldowana/) });
    expect(removeFiles).not.toHaveBeenCalled();
  });

  it("osoba spoza listy partnera (zwykły uczestnik / inny partner): nie znaleziono", async () => {
    db.results["attendees:update"] = () => ({ data: [], error: null });
    const res = await removePartnerAttendeeAction(PARTNER_A, ATTENDEE);
    expect(res.message).toMatch(/Nie znaleziono/);
  });
});

describe("ponowna wysyłka biletu", () => {
  it("osoba spoza listy partnera: nie znaleziono, bez maila", async () => {
    const res = await resendPartnerTicketAction(PARTNER_A, ATTENDEE);
    expect(res.status).toBe("error");
    expect(queued).not.toHaveBeenCalled();
    const read = db.calls.find((c) => c.table === "attendees");
    expect(read?.filters).toEqual(expect.arrayContaining([["partner_id", PARTNER_A], ["event_id", "ev1"]]));
  });

  it("wysłany przed chwilą: odmowa (ograniczenie częstotliwości)", async () => {
    db.results["attendees:select"] = () => ({
      data: { id: ATTENDEE, email: "anna@firma.pl", first_name: "Anna", status: "approved", ticket_sent_at: new Date().toISOString() },
      error: null,
    });
    const res = await resendPartnerTicketAction(PARTNER_A, ATTENDEE);
    expect(res.message).toMatch(/przed chwilą/);
    expect(queued).not.toHaveBeenCalled();
  });

  it("dawno wysłany: do kolejki z informacją o partnerze", async () => {
    db.results["attendees:select"] = () => ({
      data: { id: ATTENDEE, email: "anna@firma.pl", first_name: "Anna", status: "approved", ticket_sent_at: "2026-01-01T00:00:00Z" },
      error: null,
    });
    const res = await resendPartnerTicketAction(PARTNER_A, ATTENDEE);
    expect(res.status).toBe("success");
    expect(queued).toHaveBeenCalledWith(expect.objectContaining({ attendeeId: ATTENDEE, partnerName: "Firma A", markTicketSent: true }));
  });
});

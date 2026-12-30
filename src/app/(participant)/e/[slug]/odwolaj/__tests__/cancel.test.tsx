import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TransientDbError } from "@/lib/db-errors";
import { buildNoShowTerms, type StoredRegistrationTerms } from "@/lib/no-show-core";

// Strona i akcja „Odwołaj rezerwację”: wyświetlenie nic nie zmienia, akcja sprawdza tożsamość z cookie,
// aktualny skutek (bezpłatnie / po terminie) i kończy sesję dopiero po udanym odwołaniu.

const ctx = {
  attendee: null as Record<string, unknown> | null,
  access: { offered: true, reason: null, terms: null } as Record<string, unknown>,
  allowed: true,
};
const cancel = vi.fn<(p: unknown) => Promise<{ result: string; late: boolean }>>();
const finish = vi.fn();
const getAccess = vi.fn(async () => ctx.access);
const getAttendee = vi.fn(async (..._a: unknown[]) => ctx.attendee);

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "eventro.pl" }) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/lib/request-origin", () => ({ getOrigin: () => "https://eventro.pl" }));
vi.mock("@/lib/events", () => ({
  getEventBySlugForRegistration: async () => ({
    id: "ev1",
    slug: "expo",
    name: "Expo",
    status: "published",
    registration_open: true,
    timezone: "Europe/Warsaw",
    starts_at: null,
    ends_at: null,
    location: null,
    logo_url: null,
  }),
  getRegistrationUnavailableReason: () => null,
}));
vi.mock("@/lib/cancel-session", () => ({
  getCancellationAttendee: (...a: unknown[]) => getAttendee(...a),
  finishCancellationSession: (...a: unknown[]) => finish(...a),
  checkCancellationRateLimit: async () => ctx.allowed,
}));
vi.mock("@/lib/registration-terms", () => ({ getCancellationAccess: () => getAccess() }));
vi.mock("@/lib/registration-cancel", () => ({ cancelRegistrationAndNotify: (p: unknown) => cancel(p) }));

const { cancelMyRegistration } = await import("../actions");
const { default: Page } = await import("../page");

function terms(until: string, over: Partial<StoredRegistrationTerms> = {}): StoredRegistrationTerms {
  const built = buildNoShowTerms(
    { feeNet: 25_000, freeCancelUntil: until, timezone: "Europe/Warsaw" },
    new Date("2020-01-01T00:00:00Z"),
  );
  return {
    attendeeId: "a1",
    eventId: "ev1",
    feeNet: 25_000,
    currency: "PLN",
    freeCancelUntil: until,
    termsText: built.text,
    acceptedAt: "2020-01-01T00:00:00Z",
    approvedAt: "2020-01-01T00:00:00Z",
    invoiceData: null,
    lateCancel: false,
    feeWaivedAt: null,
    feeInvoicedAt: null,
    ...over,
  };
}
const FUTURE = "2099-05-10T21:59:59.999Z";
const PAST = "2021-05-10T21:59:59.999Z";

function submit(fields: Record<string, string> = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries({ registration: "a1", outcome: "free", ...fields })) form.set(k, v);
  return cancelMyRegistration("expo", { message: null }, form);
}
const render = async (query: Record<string, string> = {}) => renderToStaticMarkup(await Page({ params: Promise.resolve({ slug: "expo" }), searchParams: Promise.resolve(query) }));

beforeEach(() => {
  ctx.attendee = { id: "a1", status: "approved", first_name: "Łucja", last_name: "Nowak", email: "l@example.com", qr_code_token: "tok", cancelled_at: null };
  ctx.access = { offered: true, reason: null, terms: terms(FUTURE) };
  ctx.allowed = true;
  cancel.mockReset().mockResolvedValue({ result: "cancelled", late: false });
  finish.mockReset();
  getAccess.mockClear();
  getAttendee.mockReset().mockImplementation(async () => ctx.attendee);
});

describe("akcja odwołania", () => {
  it("odwołuje, kończy sesję i wraca na stronę z potwierdzeniem", async () => {
    await expect(submit()).rejects.toThrow("REDIRECT /expo/odwolaj?odwolano=1");
    expect(cancel).toHaveBeenCalledWith(expect.objectContaining({ eventId: "ev1", origin: "https://eventro.pl" }));
    expect(finish).toHaveBeenCalledWith("ev1", "tok");
  });

  it("drugie kliknięcie: potwierdzenie bez ponownego odwołania", async () => {
    ctx.attendee = { ...ctx.attendee, status: "rejected", cancelled_at: "2027-05-01T10:00:00Z" };
    await expect(submit()).rejects.toThrow("REDIRECT /expo/odwolaj");
    expect(cancel).not.toHaveBeenCalled();
  });

  it("brak tożsamości, inna rezerwacja niż na stronie, limit prób: bez odwołania", async () => {
    expect((await submit({ registration: "a2" })).message).toContain("nieaktualna");
    ctx.allowed = false;
    expect((await submit()).message).toContain("Zbyt wiele prób");
    ctx.attendee = null;
    expect((await submit()).message).toContain("Nie rozpoznaliśmy");
    expect(cancel).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
  });

  it("termin minął po wyświetleniu strony: najpierw pokazuje opłatę, odwołuje dopiero po potwierdzeniu", async () => {
    ctx.access = { offered: true, reason: null, terms: terms(PAST) };
    const state = await submit({ outcome: "free" });
    expect(state.outcome?.kind).toBe("late");
    expect(state.outcome?.text).toContain("250 zł netto + VAT");
    expect(cancel).not.toHaveBeenCalled();
    await expect(submit({ outcome: "late" })).rejects.toThrow("REDIRECT");
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["checked_in", "wejście"],
    ["ended", "zakończyło"],
    ["not_allowed", "organizatora"],
    ["unavailable", "organizatora"],
    ["error", "Nie udało się"],
  ])("wynik %s: komunikat, sesja zostaje", async (result, text) => {
    cancel.mockResolvedValue({ result, late: false });
    expect((await submit()).message).toContain(text);
    expect(finish).not.toHaveBeenCalled();
  });

  it("chwilowy błąd bazy: komunikat zamiast wyjątku", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    getAttendee.mockRejectedValue(new TransientDbError("attendee", "57014"));
    expect((await submit()).message).toBeTruthy();
    expect(finish).not.toHaveBeenCalled();
    log.mockRestore();
  });
});

describe("strona odwołania", () => {
  it("wyświetlenie: wydarzenie, warunki i skutek, niczego nie odwołuje i nie pokazuje tokenu", async () => {
    const html = await render();
    expect(html).toContain("Łucja Nowak");
    expect(html).toContain("Expo");
    expect(html).toContain("Udział w wydarzeniu jest bezpłatny.");
    expect(html).toContain("Odwołanie jest bezpłatne");
    expect(html).toContain("Odwołaj rezerwację</button>");
    expect(html).not.toContain("tok");
    expect(cancel).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
  });

  it("po udanym odwołaniu prosi o rezerwację z linku, a nie z sesji innej osoby", async () => {
    await render({ odwolano: "1" });
    expect(getAttendee).toHaveBeenLastCalledWith(expect.anything(), { justCancelled: true });
    await render();
    expect(getAttendee).toHaveBeenLastCalledWith(expect.anything(), { justCancelled: false });
  });

  it("zatwierdzony dopiero po terminie: odwołanie bezpłatne", async () => {
    ctx.access = { offered: true, reason: null, terms: terms(PAST, { approvedAt: "2021-05-12T10:00:00Z" }) };
    const html = await render();
    expect(html).toContain("Odwołanie jest bezpłatne");
    expect(html).not.toContain("może obciążyć");
  });

  it("po terminie: wyraźnie o możliwej opłacie", async () => {
    ctx.access = { offered: true, reason: null, terms: terms(PAST) };
    const html = await render();
    expect(html).toContain("odwołujesz po terminie");
    expect(html).toContain("może obciążyć Cię opłatą 250 zł netto + VAT");
  });

  it("po odwołaniu: potwierdzenie zgodne z zapisanym wynikiem i ponowny zapis", async () => {
    ctx.attendee = { ...ctx.attendee, status: "rejected", cancelled_at: "2027-05-01T10:00:00Z" };
    ctx.access = { offered: false, reason: "inactive", terms: terms(FUTURE) };
    let html = await render();
    expect(html).toContain("Udział odwołany");
    expect(html).toContain("odwołana w terminie");
    expect(html).toContain("Zapisz się ponownie");
    expect(html).not.toContain("<form");
    ctx.access = { offered: false, reason: "inactive", terms: terms(PAST, { lateCancel: true }) };
    html = await render();
    expect(html).toContain("odwołana po terminie");
  });

  it("odrzucony przez organizatora i osoba bez warunków: bez formularza", async () => {
    ctx.attendee = { ...ctx.attendee, status: "rejected", cancelled_at: null };
    ctx.access = { offered: false, reason: "inactive", terms: null };
    expect(await render()).toContain("nie jest aktywna");
    ctx.access = { offered: false, reason: "not_self_registered", terms: null };
    const html = await render();
    expect(html).toContain("napisz do organizatora");
    expect(html).not.toContain("<form");
  });

  it("bez tożsamości: wskazówka zamiast formularza", async () => {
    ctx.attendee = null;
    const html = await render();
    expect(html).toContain("Nie rozpoznaliśmy");
    expect(html).not.toContain("<form");
  });
});

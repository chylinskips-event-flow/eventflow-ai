import { beforeEach, describe, expect, it, vi } from "vitest";
import { TransientDbError } from "@/lib/db-errors";

// Maile z biletem i o oczekiwaniu: warunki udziału i link „Odwołaj rezerwację”.

const sent: { html: string }[] = [];
const ctx = {
  template: null as Record<string, unknown> | null,
  attendee: null as Record<string, unknown> | null,
  terms: null as Record<string, unknown> | null,
  termsError: null as { code: string } | null,
  tickets: [] as unknown[],
  tables: [] as string[],
};

vi.mock("@/lib/email/send", () => ({ sendAppEmail: async (p: { html: string }) => void sent.push(p) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      ctx.tables.push(table);
      const b = {
        select: () => b,
        eq: () => b,
        limit: async () => ({ data: ctx.tickets, error: null }),
        maybeSingle: async () => {
          if (table === "attendees") return { data: ctx.attendee, error: null };
          if (table === "attendee_registration_terms") return { data: ctx.terms, error: ctx.termsError };
          return { data: ctx.template, error: null };
        },
      };
      return b;
    },
  }),
}));

const { sendAttendeeConfirmationEmail, sendAttendeePendingApprovalEmail } = await import("../email/attendee-confirmation");

const base = { id: "ev1", slug: "expo", name: "Expo", status: "published", starts_at: "2099-05-13T07:00:00Z", ends_at: "2099-05-13T15:00:00Z", timezone: "Europe/Warsaw" };
const feeEvent = { ...base, no_show_fee_net: 25_000, free_cancel_days: 3, registration_invoice: "required" } as never;
const URL = "https://eventro.pl/expo/a/qr-tok?next=odwolaj";

const confirm = (over: Record<string, unknown> = {}) =>
  sendAttendeeConfirmationEmail({
    to: "a@example.com",
    firstName: "Ola",
    event: feeEvent,
    qrCodeToken: "qr-tok",
    checkInToken: "ci",
    origin: "https://eventro.pl",
    attendeeId: "a1",
    ...over,
  });

beforeEach(() => {
  sent.length = 0;
  ctx.tables.length = 0;
  ctx.template = null;
  ctx.termsError = null;
  ctx.tickets = [];
  ctx.attendee = { id: "a1", status: "approved", checked_in_at: null, imported_at: null, partner_id: null };
  ctx.terms = {
    attendee_id: "a1",
    event_id: "ev1",
    fee_net: 25_000,
    terms_text: "Opłata <250> zł & VAT.\n\nTreść zgody.",
    free_cancel_until: "2099-05-10T21:59:59.999Z",
    accepted_at: "2027-01-01T00:00:00Z",
    approved_at: "2027-01-01T00:00:00Z",
  };
});

describe("dopisek o odwołaniu rezerwacji", () => {
  it("bilet: zaakceptowana treść (escapowana, bez zgody) i link przed </body>", async () => {
    await confirm();
    const { html } = sent[0];
    expect(html).toContain("Opłata &lt;250&gt; zł &amp; VAT.");
    expect(html).not.toContain("Treść zgody");
    expect(html).toContain(`href="${URL}"`);
    expect(html.indexOf(URL)).toBeLessThan(html.toLowerCase().lastIndexOf("</body>"));
  });

  it("bilet wysłany po terminie: mówi, że termin minął i co oznacza odwołanie", async () => {
    vi.useFakeTimers({ now: new Date("2099-05-12T10:00:00Z") });
    try {
      await confirm();
      // Zatwierdzony dopiero po terminie: opłata go nie dotyczy, stara treść nie obiecuje minionego terminu.
      ctx.terms = { ...ctx.terms, approved_at: "2099-05-12T09:00:00Z" };
      await confirm();
    } finally {
      vi.useRealTimers();
    }
    expect(sent[0].html).toContain("Termin bezpłatnego odwołania rezerwacji minął 10 maja 2099.");
    expect(sent[0].html).toContain("może obciążyć Cię opłatą 250 zł netto + VAT");
    expect(sent[1].html).toContain("opłata za nieobecność Cię nie dotyczy");
    expect(sent[1].html).not.toContain("Opłata &lt;250&gt;");
    expect(sent[1].html).toContain(URL);
  });

  it("dopisek leży wewnątrz komórki szkieletu, nie poza tabelą (przycinany w Gmailu)", async () => {
    await confirm();
    const { html } = sent[0];
    const tail = html.slice(html.indexOf(URL));
    expect(tail).toMatch(/<\/td>\s*<\/tr>\s*<\/table>\s*<\/body>/);
  });

  it("własny szablon organizatora też ma dopisek", async () => {
    ctx.template = { subject: "Bilet", body: "<p>Mój szablon</p>", body_mode: "html" };
    await confirm();
    expect(sent[0].html).toContain("Mój szablon");
    expect(sent[0].html).toContain(URL);
  });

  it("mail o oczekiwaniu: ten sam dopisek; bez danych rejestracji — jak dotąd", async () => {
    ctx.attendee = { ...ctx.attendee, status: "pending" };
    const p = { to: "a@example.com", firstName: "Ola", event: feeEvent };
    await sendAttendeePendingApprovalEmail({
      ...p,
      registration: { attendeeId: "a1", qrCodeToken: "qr-tok", origin: "https://eventro.pl" },
    });
    await sendAttendeePendingApprovalEmail(p);
    expect(sent[0].html).toContain(URL);
    expect(sent[0].html).toContain("Opłata dotyczy tylko zatwierdzonych zgłoszeń.");
    expect(sent[1].html).not.toContain("odwolaj");
  });

  it("samodzielny zapis bez warunków przy wydarzeniu z opłatą: sam link, bez opłaty", async () => {
    ctx.terms = null;
    await confirm();
    expect(sent[0].html).toContain(URL);
    expect(sent[0].html).not.toContain("Opłata");
  });

  it("import, partner i bilet bez warunków: bez dopisku", async () => {
    ctx.terms = null;
    ctx.attendee = { ...ctx.attendee, imported_at: "2027-01-01" };
    await confirm();
    ctx.attendee = { ...ctx.attendee, imported_at: null };
    ctx.tickets = [{ id: "t1" }];
    await confirm();
    await confirm({ partnerName: "Firma A" });
    for (const mail of sent) expect(mail.html).not.toContain("odwolaj");
  });

  it("wydarzenie bez kolumn (przed migracją): bez dodatkowych zapytań i dopisku", async () => {
    await confirm({ event: base as never });
    expect(sent[0].html).not.toContain("odwolaj");
    expect(ctx.tables).not.toContain("attendees");
    expect(ctx.tables).not.toContain("attendee_registration_terms");
  });

  it("opłata wyłączona: dopisek tylko dla osób z zapisanymi warunkami", async () => {
    const event = { ...base, no_show_fee_net: null, free_cancel_days: 3, registration_invoice: "off" } as never;
    await confirm({ event });
    ctx.terms = null;
    await confirm({ event });
    expect(sent[0].html).toContain(URL);
    expect(sent[1].html).not.toContain("odwolaj");
  });

  it("błąd odczytu warunków: mail nie wychodzi bez nich (kolejka ponowi)", async () => {
    ctx.termsError = { code: "57014" };
    await expect(confirm()).rejects.toBeInstanceOf(TransientDbError);
    expect(sent).toHaveLength(0);
  });
});

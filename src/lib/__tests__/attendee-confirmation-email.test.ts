import { describe, it, expect, vi, beforeEach } from "vitest";

// Mail potwierdzenia rejestracji: QR inline (Content-ID zgodny z szablonem), jeden załącznik,
// przycisk do panelu, link awaryjny, układ marki, polskie znaki, bez placeholderów.

type Attachment = { filename: string; content: Buffer; contentId?: string };
const sent: { to: string; subject: string; html: string; attachments?: Attachment[]; replyTo?: string }[] = [];
const ctx = {
  customTemplate: null as null | Record<string, unknown>,
  org: null as null | Record<string, unknown>,
  ownerEmail: null as null | string,
};

vi.mock("@/lib/email/send", () => ({
  sendAppEmail: async (p: (typeof sent)[number]) => void sent.push(p),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const b = {
        select: () => b,
        eq: () => b,
        maybeSingle: async () => ({ data: table === "organizations" ? ctx.org : ctx.customTemplate, error: null }),
      };
      return b;
    },
    auth: { admin: { getUserById: async () => ({ data: { user: ctx.ownerEmail ? { email: ctx.ownerEmail } : null } }) } },
  }),
}));

const { sendAttendeeConfirmationEmail } = await import("../email/attendee-confirmation");

const event = { id: "ev1", slug: "next-stop", name: "Next Stop Łódź" } as never;

beforeEach(() => {
  sent.length = 0;
  ctx.customTemplate = null;
  ctx.org = null;
  ctx.ownerEmail = null;
});

async function send(over: Record<string, unknown> = {}) {
  await sendAttendeeConfirmationEmail({
    to: "ania@example.com",
    firstName: "Łucja",
    event,
    qrCodeToken: "qr-tok",
    checkInToken: "ci-tok",
    origin: "https://eventro.pl",
    ...over,
  });
  return sent[0];
}

describe("mail potwierdzenia rejestracji", () => {
  it("QR jest obrazem inline z jedynego załącznika (cid zgodny)", async () => {
    const mail = await send();
    expect(mail.attachments).toHaveLength(1);
    const [att] = mail.attachments!;
    expect(att.contentId).toBe("qr-code");
    expect(att.filename).toMatch(/\.png$/);
    expect(att.content.subarray(1, 4).toString()).toBe("PNG");
    expect(mail.html).toContain(`src="cid:${att.contentId}"`);
  });

  it("treść: nagłówek z nazwą wydarzenia, powitanie, przycisk, link awaryjny, stopka marki", async () => {
    const mail = await send();
    expect(mail.subject).toBe("Potwierdzenie rejestracji: Next Stop Łódź");
    expect(mail.html).toContain("Next Stop Łódź");
    expect(mail.html).toContain("Witaj, Łucja!");
    expect(mail.html).toContain("Pokaż ten kod przy wejściu");
    expect(mail.html).toContain(">Otwórz mój panel<");
    expect(mail.html).toContain("Jeśli przycisk nie działa");
    expect(mail.html).toContain("Eventro · eventro.pl");
    expect(mail.html).toContain("#4f46e5");
    // przycisk + link awaryjny (href + tekst) → eventro.pl/{slug}/a/{token}
    expect(mail.html.match(/https:\/\/eventro\.pl\/next-stop\/a\/qr-tok/g)).toHaveLength(3);
  });

  it("bez placeholderów i niepodstawionych zmiennych, bez flexboxa", async () => {
    const mail = await send();
    expect(mail.html).not.toMatch(/\[[^\]]*\]/);
    expect(mail.html).not.toMatch(/\{(imię|nazwa_eventu|link_dostępu)\}/);
    expect(mail.html).not.toContain("display: flex");
  });

  it("zatwierdzenie przez organizatora korzysta z tego samego układu", async () => {
    const mail = await send({ templateType: "registration_approved" });
    expect(mail.html).toContain('src="cid:qr-code"');
    expect(mail.html).toContain(">Otwórz mój panel<");
  });

  it("temat to zwykły tekst: & i < bez encji HTML, treść nadal escapowana", async () => {
    const mail = await send({
      firstName: "Ola <Admin>",
      event: { id: "ev1", slug: "rock", name: 'Rock & Roll <Live> "2026"' } as never,
    });
    expect(mail.subject).toBe('Potwierdzenie rejestracji: Rock & Roll <Live> "2026"');
    expect(mail.subject).not.toContain("&amp;");
    expect(mail.html).toContain("Rock &amp; Roll &lt;Live&gt;");
    expect(mail.html).not.toContain("<Live>");
    expect(mail.html).toContain("Witaj, Ola &lt;Admin&gt;!");
  });

  it("temat oczekiwania i odrzucenia też bez encji HTML", async () => {
    const { sendAttendeePendingApprovalEmail, sendAttendeeRejectedEmail } = await import(
      "../email/attendee-confirmation"
    );
    const ev = { id: "ev1", slug: "rock", name: "Rock & Roll" } as never;
    await sendAttendeePendingApprovalEmail({ to: "a@example.com", firstName: "A", event: ev });
    await sendAttendeeRejectedEmail({ to: "a@example.com", firstName: "A", event: ev });
    expect(sent.map((m) => m.subject)).toEqual([
      "Zgłoszenie oczekuje na zatwierdzenie: Rock & Roll",
      "Rejestracja nie została zatwierdzona: Rock & Roll",
    ]);
  });

  it("temat własnego szablonu: zmienne bez escapowania, bez nowych linii", async () => {
    const { applySubjectVariables } = await import("@/lib/message-templates");
    expect(applySubjectVariables("{imię}, bilet na {nazwa_eventu}", { imię: "Jan", nazwa_eventu: "A&B\r\nC" })).toBe(
      "Jan, bilet na A&B C",
    );
  });

  it("własny szablon HTML organizatora z cid:qr-code też dostaje obraz", async () => {
    ctx.customTemplate = {
      subject: "Bilet",
      body: '<p>Twój kod:</p><img src="cid:qr-code" alt="Kod QR" />',
      body_mode: "html",
      body_heading: null,
      body_main: null,
      body_footer: null,
    };
    const mail = await send();
    expect(mail.html).toContain('src="cid:qr-code"');
    expect(mail.attachments?.[0].contentId).toBe("qr-code");
  });

  it("logo wydarzenia: drugi załącznik inline i obraz w nagłówku", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
    const { default: sharp } = await import("sharp");
    const png = await sharp({ create: { width: 300, height: 100, channels: 3, background: "#123456" } }).png().toBuffer();
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(png)));
    const mail = await send({
      event: { ...(event as object), logo_url: "https://proj.supabase.co/storage/v1/object/public/event-logos/ev1/logo.png" },
    });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(mail.attachments?.map((a) => a.contentId)).toEqual(["qr-code", "event-logo"]);
    expect(mail.html).toContain('src="cid:event-logo"');
    expect(mail.html).toContain('alt="Next Stop Łódź"');
  });
});

describe("bilet partnera — własny temat i treść (nie „Potwierdzenie rejestracji”)", () => {
  it("temat, nadtytuł i zdanie o przekazaniu biletu przez partnera; QR i przycisk jak w bilecie", async () => {
    const mail = await send({ partnerName: "Firma A", templateType: "registration_approved" });
    expect(mail.subject).toBe("Bilet partnera: Next Stop Łódź");
    expect(mail.html).toContain(">Bilet partnera</p>");
    expect(mail.html).toContain("Firma A przekazał(a) Ci bilet na Next Stop Łódź.");
    expect(mail.html).not.toContain("Potwierdzenie rejestracji");
    expect(mail.html).not.toMatch(/rejestracja .* została potwierdzona/);
    expect(mail.html).toContain('src="cid:qr-code"');
    expect(mail.html).toContain(">Otwórz mój panel<");
    expect(mail.html).not.toMatch(/\{(imię|nazwa_eventu|link_dostępu|partner)\}/);
  });

  it("własny szablon organizatora (registration_approved) nie trafia do osoby partnera", async () => {
    ctx.customTemplate = { subject: "Twoja rejestracja!", body: "<p>Rejestracja OK {imię}</p>", body_mode: "html" };
    const mail = await send({ partnerName: "Firma A", templateType: "registration_approved" });
    expect(mail.subject).toBe("Bilet partnera: Next Stop Łódź");
    expect(mail.html).not.toContain("Rejestracja OK");
  });

  it("nazwa partnera escapowana w treści, w temacie zwykły tekst", async () => {
    const mail = await send({ partnerName: "Firma <A> & Syn", event: { id: "ev1", slug: "rock", name: "Rock & Roll" } as never });
    expect(mail.subject).toBe("Bilet partnera: Rock & Roll");
    expect(mail.html).toContain("Firma &lt;A&gt; &amp; Syn przekazał(a) Ci bilet na Rock &amp; Roll.");
    expect(mail.html).not.toContain("Firma <A>");
  });
});

describe("bilet partnera — informacja o partnerze i organizatorze (RODO)", () => {
  it("dopisek: organizator jako administrator danych z nazwą i adresem; odpowiedź trafia do organizatora", async () => {
    ctx.org = { name: "Agencja Eventowa Sp. z o.o.", billing_email: "biuro@agencja.pl", owner_user_id: "u1" };
    const mail = await send({ partnerName: "Firma A", event: { ...(event as object), organization_id: "org1" } });
    expect(mail.html).toContain("Administratorem tych danych jest organizator wydarzenia Next Stop Łódź: Agencja Eventowa Sp. z o.o.");
    expect(mail.html).toContain('href="mailto:biuro@agencja.pl"');
    expect(mail.replyTo).toBe("biuro@agencja.pl");
  });

  it("bez adresu rozliczeń: adres właściciela organizacji", async () => {
    ctx.org = { name: "Agencja", billing_email: null, owner_user_id: "u1" };
    ctx.ownerEmail = "wlasciciel@agencja.pl";
    const mail = await send({ partnerName: "Firma A", event: { ...(event as object), organization_id: "org1" } });
    expect(mail.replyTo).toBe("wlasciciel@agencja.pl");
    expect(mail.html).toContain("wlasciciel@agencja.pl");
  });

  it("bez kontaktu do organizatora: odesłanie do strony wydarzenia, replyTo domyślne", async () => {
    const mail = await send({ partnerName: "Firma A" });
    expect(mail.html).toContain("kontakt znajdziesz na stronie wydarzenia");
    expect(mail.html).toContain("https://eventro.pl/next-stop");
    expect(mail.replyTo).toBeUndefined();
  });

  it("zwykły bilet: bez replyTo organizatora", async () => {
    ctx.org = { name: "Agencja", billing_email: "biuro@agencja.pl" };
    const mail = await send({ event: { ...(event as object), organization_id: "org1" } });
    expect(mail.replyTo).toBeUndefined();
  });

  it("z partnerName: dopisek z nazwą partnera (escapowaną) przed </body>", async () => {
    const mail = await send({ partnerName: "Firma <A> & Syn", templateType: "registration_approved" });
    expect(mail.html).toContain("zgłosił Cię partner wydarzenia Firma &lt;A&gt; &amp; Syn");
    expect(mail.html).not.toContain("Firma <A>");
    expect(mail.html.indexOf("Bilet partnera:")).toBeLessThan(mail.html.toLowerCase().lastIndexOf("</body>"));
  });

  it("bez partnerName: bez dopisku", async () => {
    const mail = await send();
    expect(mail.html).not.toContain("Bilet partnera:");
  });

  it("treść bez </body>: dopisek na końcu", async () => {
    const { withPartnerNote } = await import("../email/attendee-confirmation");
    const html = withPartnerNote("<p>Cześć</p>", {
      partnerName: "Firma A",
      eventName: "E",
      organizer: { name: null, email: null },
      eventUrl: "https://eventro.pl/e",
    });
    expect(html.startsWith("<p>Cześć</p>")).toBe(true);
    expect(html).toContain("partner wydarzenia Firma A");
  });
});

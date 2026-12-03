import { describe, expect, it } from "vitest";
import { DEFAULT_EMAIL_THEME, emailTheme, renderEmail } from "@/lib/email/layout";
import { buildPartnerInviteEmail } from "@/lib/email/partner-invite";
import { buildBoothDecisionEmail } from "@/lib/email/booth-request";
import { buildPostEventFollowupEmail } from "@/lib/email/post-event-followup";
import { buildStructuredHtml } from "@/lib/message-templates";

describe("motyw maila", () => {
  it("brak, domyślny albo niepoprawny kolor = indigo Eventro", () => {
    expect(emailTheme(null)).toEqual(DEFAULT_EMAIL_THEME);
    expect(emailTheme("#000000")).toEqual(DEFAULT_EMAIL_THEME);
    expect(emailTheme("red; background:url(x)")).toEqual(DEFAULT_EMAIL_THEME);
  });

  it("ciemny kolor wydarzenia: biały tekst, link w tym samym kolorze", () => {
    expect(emailTheme("#0F766E")).toEqual({ accent: "#0f766e", onAccent: "#ffffff", link: "#0f766e" });
  });

  it("jasny kolor: ciemny tekst na pasku, link przyciemniony do czytelnego", () => {
    const t = emailTheme("#fde047");
    expect(t.onAccent).toBe("#111827");
    expect(t.link).not.toBe("#fde047");
  });

  it("szablon strukturalny przyjmuje kolor wydarzenia", () => {
    const html = buildStructuredHtml("registration_confirmed", "Witaj", "Treść", null, emailTheme("#0f766e"));
    expect(html).toContain('bgcolor="#0f766e"');
    expect(html).toContain("Potwierdzenie rejestracji");
  });
});

describe("wspólny układ maili", () => {
  it("wszystkie maile mają tę samą ramkę i stopkę, bez flexboxa", () => {
    const mails = [
      buildPartnerInviteEmail({ partnerName: "A & B", eventName: "Expo", inviteUrl: "https://eventro.pl/x" }).html,
      buildBoothDecisionEmail({
        partnerName: "A",
        eventName: "Expo",
        panelUrl: "https://eventro.pl/p",
        items: [
          { id: "1", catalog_item_id: "c", label: "Stół", unit: "szt.", qty: 2, note: null, status: "rejected", approved_qty: null, decision_note: "<b>brak</b>", reviewed_at: null },
        ],
      }).html,
      buildPostEventFollowupEmail({ firstName: "Ola", eventName: "Expo", contacts: [] }).html,
    ];
    for (const html of mails) {
      expect(html).toContain("Eventro · eventro.pl");
      expect(html).toContain("#f3f4f6");
      expect(html).not.toContain("display: flex");
    }
    expect(mails[0]).toContain("A &amp; B");
    expect(mails[1]).toContain("Odrzucone");
    expect(mails[1]).toContain("&lt;b&gt;brak&lt;/b&gt;");
  });

  it("preheader jest ukryty", () => {
    expect(renderEmail({ title: "T", heading: null, contentHtml: "", preheader: "Podgląd" })).toContain("display: none");
  });
});

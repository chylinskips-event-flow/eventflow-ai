import { describe, expect, it } from "vitest";
import {
  ASSISTANT_LIMITS,
  ASSISTANT_SYSTEM_PROMPT,
  SNAPSHOT_CAPS,
  buildEventContext,
  parseAssistantRequest,
  parseStreamChunk,
  type EventSnapshot,
} from "../ai-assistant-core";

const snapshot = (over: Partial<EventSnapshot> = {}): EventSnapshot => ({
  name: "Next Stop Łódź",
  status: "published",
  startsAt: "2027-03-10T08:00:00Z",
  endsAt: "2027-03-10T16:00:00Z",
  timezone: "Europe/Warsaw",
  location: "EC1 Łódź",
  eventType: null,
  registrationOpen: true,
  requiresApproval: true,
  publicUrl: "https://next-stop.eventro.pl",
  descriptionSections: [{ title: "O wydarzeniu", body: "Konferencja o logistyce." }],
  sessions: [
    {
      title: "Otwarcie",
      startsAt: "2027-03-10T08:30:00Z",
      endsAt: "2027-03-10T09:00:00Z",
      room: "Sala A",
      track: null,
      speakers: ["Anna Nowak"],
    },
  ],
  speakers: [{ name: "Anna Nowak", company: "Firma" }],
  tickets: [
    { name: "Standard", price: 19900, currency: "pln", total: 100, sold: 12, enabled: true, salesEnd: null },
    { name: "Wejściówka", price: 0, currency: "pln", total: null, sold: 3, enabled: false, salesEnd: null },
  ],
  attendees: { total: 40, approved: 35, pending: 5, checkedIn: 0 },
  partners: [{ name: "Logistyka SA", tier: "gold" }],
  checklistMissing: [],
  ...over,
});

const NOW = new Date("2027-03-01T10:00:00Z");

describe("buildEventContext", () => {
  it("zawiera podstawy, agendę w strefie wydarzenia, bilety, liczby i partnerów", () => {
    const text = buildEventContext(snapshot(), NOW);
    expect(text).toContain("- Nazwa: Next Stop Łódź");
    expect(text).toContain("- Status: opublikowane");
    expect(text).toContain("- Rejestracja: otwarta, z akceptacją organizatora");
    expect(text).toContain("10.03.2027, 09:30–10:00 · Otwarcie · sala: Sala A · prowadzą: Anna Nowak");
    expect(text).toContain("- Standard · 199,00 PLN · sprzedane: 12 z 100");
    expect(text).toContain("- Wejściówka · bezpłatny · sprzedane: 3 (bez limitu) · wyłączony");
    expect(text).toContain("Wszyscy zapisani: 40; zatwierdzeni: 35; czekają na akceptację: 5");
    expect(text).toContain("- Logistyka SA (gold)");
    expect(text).toContain("Wszystkie kroki wymagane są zrobione.");
    expect(text).toContain("Dzisiaj: 01.03.2027, 11:00");
  });

  it("puste listy i brakujące kroki opisuje wprost; szkic = rejestracja po publikacji", () => {
    const text = buildEventContext(
      snapshot({
        status: "draft",
        location: null,
        descriptionSections: [],
        sessions: [],
        speakers: [],
        tickets: [],
        partners: [],
        checklistMissing: ["Opublikuj: Opublikuj wydarzenie"],
      }),
      NOW,
    );
    expect(text).toContain("- Status: szkic (niepublikowane)");
    expect(text).toContain("- Rejestracja: ruszy po publikacji");
    expect(text).toContain("- Miejsce: brak");
    expect(text).toContain("Brak sekcji opisu.");
    expect(text).toContain("Brak pozycji agendy.");
    expect(text).toContain("Brak typów biletów.");
    expect(text).toContain("- Opublikuj: Opublikuj wydarzenie");
  });

  it("przycina długie listy i opisy", () => {
    const many = Array.from({ length: SNAPSHOT_CAPS.partners + 5 }, (_, i) => ({ name: `P${i}`, tier: null }));
    const text = buildEventContext(
      snapshot({ partners: many, descriptionSections: [{ title: "Długi", body: "x".repeat(5000) }] }),
      NOW,
    );
    expect(text).toContain("- …i jeszcze 5");
    expect(text).not.toContain(`P${SNAPSHOT_CAPS.partners}\n`);
    expect(text).toContain(`${"x".repeat(SNAPSHOT_CAPS.sectionChars)}…`);
  });
});

describe("ASSISTANT_SYSTEM_PROMPT", () => {
  it("mówi, że asystent niczego nie zmienia i nie wymyśla faktów", () => {
    expect(ASSISTANT_SYSTEM_PROMPT).toContain("Niczego nie zmieniasz w danych");
    expect(ASSISTANT_SYSTEM_PROMPT).toContain("Nie wymyślaj");
    expect(ASSISTANT_SYSTEM_PROMPT).toContain("Edycje");
  });
});

describe("parseAssistantRequest", () => {
  it("przyjmuje naprzemienną rozmowę kończącą się pytaniem i przycina spacje", () => {
    const r = parseAssistantRequest({
      messages: [
        { role: "user", content: " Cześć " },
        { role: "assistant", content: "Dzień dobry" },
        { role: "user", content: "Napisz post" },
      ],
    });
    expect(r).toEqual({
      ok: true,
      messages: [
        { role: "user", content: "Cześć" },
        { role: "assistant", content: "Dzień dobry" },
        { role: "user", content: "Napisz post" },
      ],
    });
  });

  it.each([
    [null],
    [{}],
    [{ messages: [] }],
    [{ messages: [{ role: "assistant", content: "x" }] }],
    [{ messages: [{ role: "user", content: "a" }, { role: "user", content: "b" }] }],
    [{ messages: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }] }],
    [{ messages: [{ role: "user", content: "   " }] }],
    [{ messages: [{ role: "user", content: 5 }] }],
    [{ messages: [{ role: "system", content: "x" }] }],
  ])("odrzuca nieprawidłową rozmowę %#", (body) => {
    expect(parseAssistantRequest(body).ok).toBe(false);
  });

  it("odrzuca za długie wiadomości i rozmowy", () => {
    expect(parseAssistantRequest({ messages: [{ role: "user", content: "a".repeat(ASSISTANT_LIMITS.maxUserChars + 1) }] }).ok).toBe(false);
    const long = Array.from({ length: ASSISTANT_LIMITS.maxMessages + 1 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: "x",
    }));
    expect(parseAssistantRequest({ messages: long })).toEqual({
      ok: false,
      message: "Rozmowa jest za długa. Zacznij nową rozmowę.",
    });
  });
});

describe("parseStreamChunk", () => {
  it("składa zdarzenia NDJSON i zostawia niedokończoną linię", () => {
    const first = parseStreamChunk('{"type":"text","text":"Ała"}\n{"type":"te');
    expect(first.events).toEqual([{ type: "text", text: "Ała" }]);
    const second = parseStreamChunk(`${first.rest}xt","text":"!"}\n{"type":"done","truncated":false}\n`);
    expect(second.events).toEqual([
      { type: "text", text: "!" },
      { type: "done", truncated: false },
    ]);
    expect(second.rest).toBe("");
  });

  it("pomija uszkodzone linie", () => {
    expect(parseStreamChunk("nie-json\n\n").events).toEqual([]);
  });
});

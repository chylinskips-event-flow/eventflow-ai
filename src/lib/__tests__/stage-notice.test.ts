import { describe, expect, it } from "vitest";
import { noticeQueue, shouldContinue, summarizeNotices } from "../stage-notice-core";
import { buildStageNoticeEmail, STAGE_NOTICE_NOTE_MAX } from "../email/stage-notice";

const person = (id: string, created_at: string, email: string | null = `${id}@example.test`) => ({ id, email, created_at });

describe("noticeQueue i summarizeNotices", () => {
  const all = [
    person("a", "2026-12-01T10:00:00Z"),
    person("b", "2026-12-02T10:00:00Z"),
    person("bez-adresu", "2026-12-02T10:00:00Z", " "),
    person("pozniej", "2026-12-20T10:00:00Z"),
  ];

  it("start teraz: wszyscy z adresem bez maila", () => {
    expect(noticeQueue(all, new Set(["a"]), null).map((a) => a.id)).toEqual(["b", "pozniej"]);
  });

  it("po starcie: kolejka bez zapisanych później i bez tych, którzy dostali mail", () => {
    expect(noticeQueue(all, new Set(["a"]), "2026-12-10T00:00:00Z").map((a) => a.id)).toEqual(["b"]);
  });

  it("podsumowanie: przed pierwszym startem nie ma kolejki do dosłania, jest kandydat na premierę", () => {
    expect(summarizeNotices(all, new Set(), null)).toEqual({ startedAt: null, sent: 0, remaining: 0, pendingNow: 3 });
  });

  it("podsumowanie: wysłani liczą się tylko spośród obecnych zatwierdzonych", () => {
    const s = summarizeNotices(all, new Set(["a", "anulowany"]), "2026-12-10T00:00:00Z");
    expect(s).toEqual({ startedAt: "2026-12-10T00:00:00Z", sent: 1, remaining: 1, pendingNow: 2 });
  });
});

describe("shouldContinue", () => {
  it("kontynuuje, gdy coś wyszło albo inna karta zajęła osoby i kolejka nie jest pusta", () => {
    expect(shouldContinue({ sent: 3, skipped: 0, remaining: 5 })).toBe(true);
    expect(shouldContinue({ sent: 0, skipped: 10, remaining: 5 })).toBe(true);
  });
  it("kończy przy pustej kolejce albo partii bez żadnej wysyłki (awaria dostawcy)", () => {
    expect(shouldContinue({ sent: 10, skipped: 0, remaining: 0 })).toBe(false);
    expect(shouldContinue({ sent: 0, skipped: 0, remaining: 5 })).toBe(false);
  });
});

describe("buildStageNoticeEmail", () => {
  const base = { firstName: "Ola", eventName: "Konf <2027>", accessUrl: "https://eventro.pl/e/konf/a/tok?x=1&y=2" };

  it("program: temat, powitanie, przycisk z osobistym linkiem, nazwa escapowana", () => {
    const { subject, html } = buildStageNoticeEmail({ ...base, kind: "program" });
    expect(subject).toBe("Program wydarzenia Konf <2027> jest już dostępny");
    expect(html).toContain("Cześć, Ola!");
    expect(html).toContain("Konf &lt;2027&gt;");
    expect(html).not.toContain("Konf <2027>");
    expect(html).toContain("Zobacz program");
    expect(html).toContain('href="https://eventro.pl/e/konf/a/tok?x=1&amp;y=2"');
  });

  it("partnerzy: inny temat i przycisk; bez imienia ogólne powitanie", () => {
    const { subject, html } = buildStageNoticeEmail({ ...base, firstName: " ", kind: "partners" });
    expect(subject).toBe("Poznaj partnerów wydarzenia Konf <2027>");
    expect(html).toContain("Cześć!");
    expect(html).toContain("Zobacz partnerów");
  });

  it("dopisek organizatora escapowany, z przełamaniem linii i przycięty do limitu", () => {
    const { html } = buildStageNoticeEmail({ ...base, kind: "program", note: "<b>Hej</b>\nDo zobaczenia" });
    expect(html).toContain("&lt;b&gt;Hej&lt;/b&gt;<br>Do zobaczenia");
    const long = buildStageNoticeEmail({ ...base, kind: "program", note: "x".repeat(STAGE_NOTICE_NOTE_MAX + 50) });
    expect(long.html).toContain("x".repeat(STAGE_NOTICE_NOTE_MAX));
    expect(long.html).not.toContain("x".repeat(STAGE_NOTICE_NOTE_MAX + 1));
  });

  it("bez dopisku nie ma ramki z dopiskiem", () => {
    const { html } = buildStageNoticeEmail({ ...base, kind: "program", note: "   " });
    expect(html).not.toContain("border-left: 4px solid");
  });
});

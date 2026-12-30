import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// Strony z podziękowaniem po zapisie na wydarzenie z opłatą za nieobecność: komu i co przypominają.

const ctx = { tickets: false };
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "eventro.pl" }) }));
vi.mock("@/lib/request-origin", () => ({ getOrigin: () => "https://eventro.pl" }));
vi.mock("@/lib/events", () => ({
  getEventBySlugForRegistration: async () => ({
    id: "ev1",
    slug: "expo",
    name: "Expo",
    status: "published",
    timezone: "Europe/Warsaw",
    starts_at: "2099-05-13T07:00:00Z",
    ends_at: "2099-05-13T15:00:00Z",
    no_show_fee_net: 25_000,
    free_cancel_days: 3,
    registration_invoice: "required",
  }),
}));
vi.mock("@/lib/tickets", () => ({ eventUsesTickets: async () => ctx.tickets }));
vi.mock("@/lib/message-templates", () => ({
  getTemplate: async () => ({ body: "Dziękujemy" }),
  applyVariables: (s: string) => s,
  templateToPlainText: (s: string) => s,
}));
vi.mock("@/app/embed/[slug]/embed-frame", () => ({ EmbedFrame: ({ children }: { children: React.ReactNode }) => children }));

const { default: Welcome } = await import("../welcome/page");
const { default: EmbedThanks } = await import("@/app/embed/[slug]/gotowe/page");

const render = async (Page: typeof Welcome, status: string) =>
  renderToStaticMarkup(
    await Page({ params: Promise.resolve({ slug: "expo" }), searchParams: Promise.resolve({ name: "Ola", status }) }),
  );
const PENDING = "Opłata dotyczy tylko zatwierdzonych zgłoszeń.";

beforeEach(() => {
  ctx.tickets = false;
});

describe.each([
  ["welcome", Welcome],
  ["embed/gotowe", EmbedThanks],
])("%s", (_name, Page) => {
  it("przypomina o opłacie; oczekującym mówi, że do zatwierdzenia ich nie dotyczy", async () => {
    const approved = await render(Page, "approved");
    expect(approved).toContain("250 zł netto + VAT");
    expect(approved).not.toContain(PENDING);
    expect(await render(Page, "pending")).toContain(PENDING);
  });
});

it("welcome po zamówieniu biletu: bez opłaty, której ta osoba nie zaakceptowała", async () => {
  ctx.tickets = true;
  expect(await render(Welcome, "pending")).not.toContain("Opłata");
});

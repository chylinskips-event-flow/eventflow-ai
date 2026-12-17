import { beforeEach, describe, expect, it } from "vitest";
import {
  __markdownMemoCharsForTests,
  __markdownMemoSizeForTests,
  __resetMarkdownMemoForTests,
  __setMarkdownMemoLimitsForTests,
  renderMarkdown,
} from "@/lib/markdown";

beforeEach(() => __resetMarkdownMemoForTests());

describe("renderMarkdown", () => {
  it("renderuje GFM i sanityzuje HTML", async () => {
    expect(await renderMarkdown("**a** ~~b~~")).toBe("<p><strong>a</strong> <del>b</del></p>");
    const html = await renderMarkdown('<script>alert(1)</script>\n\n[x](javascript:alert(1))');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("javascript:");
  });

  it("pusty albo sam biały znak → pusty napis, bez zapamiętywania", async () => {
    expect(await renderMarkdown("")).toBe("");
    expect(await renderMarkdown("  \n ")).toBe("");
    expect(__markdownMemoSizeForTests()).toBe(0);
  });

  it("ten sam tekst → ten sam wynik z pamięci; kolejne wywołania procesora działają (freeze)", async () => {
    const first = await renderMarkdown("# Tytuł");
    expect(await renderMarkdown("# Tytuł")).toBe(first);
    expect(__markdownMemoSizeForTests()).toBe(1);
    expect(await renderMarkdown("- a\n- b")).toBe("<ul>\n<li>a</li>\n<li>b</li>\n</ul>");
    expect(__markdownMemoSizeForTests()).toBe(2);
  });

  it("pamięć ograniczona do 500 wpisów — najstarsze wypadają", async () => {
    for (let i = 0; i < 510; i++) await renderMarkdown(`tekst ${i}`);
    expect(__markdownMemoSizeForTests()).toBe(500);
    expect(await renderMarkdown("tekst 0")).toBe("<p>tekst 0</p>");
    expect(__markdownMemoSizeForTests()).toBe(500);
  });

  it("bardzo długi tekst renderuje się, ale nie trafia do pamięci", async () => {
    const long = "a".repeat(20_001);
    expect(await renderMarkdown(long)).toBe(`<p>${long}</p>`);
    expect(__markdownMemoSizeForTests()).toBe(0);
  });
  it("tabela GFM rozdmuchana do >100 tys. znaków HTML renderuje się, ale nie trafia do pamięci", async () => {
    const cols = 50;
    const table = `|${"a|".repeat(cols)}\n|${"-|".repeat(cols)}\n${"|\n".repeat(2000)}`;
    expect(table.length).toBeLessThanOrEqual(20_000);
    const html = await renderMarkdown(table);
    expect(html.length).toBeGreaterThan(100_000);
    expect(__markdownMemoSizeForTests()).toBe(0);
    expect(__markdownMemoCharsForTests()).toBe(0);
  });

  it("wynik dokładnie na granicy limitu wyjścia jest zapamiętywany, o znak dłuższy — nie", async () => {
    const html = await renderMarkdown("abc");
    __resetMarkdownMemoForTests();
    __setMarkdownMemoLimitsForTests({ maxOutput: html.length });
    await renderMarkdown("abc");
    expect(__markdownMemoSizeForTests()).toBe(1);
    __setMarkdownMemoLimitsForTests({ maxOutput: html.length - 1 });
    await renderMarkdown("abd");
    expect(__markdownMemoSizeForTests()).toBe(1);
  });

  it("łączny budżet znaków HTML — po przekroczeniu wypadają najstarsze wpisy", async () => {
    // Każdy wynik "<p>tekst N</p>" dla N 0..9 ma 14 znaków; budżet mieści 3 takie wpisy.
    __setMarkdownMemoLimitsForTests({ budget: 42 });
    for (let i = 0; i < 3; i++) await renderMarkdown(`tekst ${i}`);
    expect(__markdownMemoSizeForTests()).toBe(3);
    expect(__markdownMemoCharsForTests()).toBe(42);
    await renderMarkdown("tekst 3");
    expect(__markdownMemoSizeForTests()).toBe(3);
    expect(__markdownMemoCharsForTests()).toBe(42);
    // Dłuższy wynik (22 znaki) wypiera dwa najstarsze.
    await renderMarkdown("dłuższy tekst 4");
    expect(__markdownMemoCharsForTests()).toBeLessThanOrEqual(42);
    expect(__markdownMemoSizeForTests()).toBe(2);
    // "tekst 0" wypadło — ponowne wywołanie renderuje od nowa i znów mieści się w budżecie.
    expect(await renderMarkdown("tekst 0")).toBe("<p>tekst 0</p>");
    expect(__markdownMemoCharsForTests()).toBeLessThanOrEqual(42);
  });

  it("licznik znaków maleje przy wypadaniu wpisów z limitu 500", async () => {
    for (let i = 0; i < 510; i++) await renderMarkdown(`x${i % 10}${i}`);
    expect(__markdownMemoSizeForTests()).toBe(500);
    let expected = 0;
    for (let i = 10; i < 510; i++) expected += `<p>x${i % 10}${i}</p>`.length;
    expect(__markdownMemoCharsForTests()).toBe(expected);
  });

  it("równoległe renderowanie tego samego tekstu nie dubluje licznika znaków", async () => {
    const [a, b] = await Promise.all([renderMarkdown("**r**"), renderMarkdown("**r**")]);
    expect(a).toBe(b);
    expect(__markdownMemoSizeForTests()).toBe(1);
    expect(__markdownMemoCharsForTests()).toBe(a.length);
  });
});

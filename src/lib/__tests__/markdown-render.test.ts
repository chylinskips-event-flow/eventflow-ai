import { beforeEach, describe, expect, it } from "vitest";
import { __markdownMemoSizeForTests, __resetMarkdownMemoForTests, renderMarkdown } from "@/lib/markdown";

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
});

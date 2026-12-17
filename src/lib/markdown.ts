// Server-only markdown renderer — never import this in client components.
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";

// Jeden zamrożony procesor na moduł (freeze: konfiguracja nie zmieni się między wywołaniami).
const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeSanitize)
  .use(rehypeStringify)
  .freeze();

// Pamięć wyników w instancji: HTML jest czystą funkcją treści, a te same teksty sekcji renderuje
// każde wyświetlenie strony wydarzenia. Ograniczony rozmiar (najstarsze wypadają), bardzo długich
// tekstów nie zapamiętujemy. Limitujemy też wyjście: tabele GFM potrafią z 20 tys. znaków wejścia
// zrobić megabajty HTML — takich wyników nie zapamiętujemy, a łączna długość zapamiętanego HTML
// ma budżet (po przekroczeniu wypadają najstarsze wpisy).
const MEMO_MAX = 500;
const MEMO_MAX_INPUT = 20_000;
const DEFAULT_MEMO_MAX_OUTPUT = 100_000;
const DEFAULT_MEMO_BUDGET = 5_000_000;
let memoMaxOutput = DEFAULT_MEMO_MAX_OUTPUT;
let memoBudget = DEFAULT_MEMO_BUDGET;
const memo = new Map<string, string>();
let memoChars = 0;

/** Tylko testy: czyści pamięć wyników i przywraca domyślne limity. */
export function __resetMarkdownMemoForTests(): void {
  memo.clear();
  memoChars = 0;
  memoMaxOutput = DEFAULT_MEMO_MAX_OUTPUT;
  memoBudget = DEFAULT_MEMO_BUDGET;
}

/** Tylko testy: liczba zapamiętanych wyników. */
export function __markdownMemoSizeForTests(): number {
  return memo.size;
}

/** Tylko testy: łączna liczba znaków zapamiętanego HTML. */
export function __markdownMemoCharsForTests(): number {
  return memoChars;
}

/** Tylko testy: nadpisuje limity wyjścia (pojedynczy wynik / łączny budżet). */
export function __setMarkdownMemoLimitsForTests(limits: { maxOutput?: number; budget?: number }): void {
  if (limits.maxOutput !== undefined) memoMaxOutput = limits.maxOutput;
  if (limits.budget !== undefined) memoBudget = limits.budget;
}

function evictOldest(): void {
  const key = memo.keys().next().value as string;
  memoChars -= memo.get(key)?.length ?? 0;
  memo.delete(key);
}

export async function renderMarkdown(md: string): Promise<string> {
  if (!md.trim()) return "";
  const cached = memo.get(md);
  if (cached !== undefined) return cached;
  const html = String(await processor.process(md));
  // Równoległe wywołania z tym samym tekstem: drugi zapis nie może zdublować licznika znaków.
  if (md.length <= MEMO_MAX_INPUT && html.length <= memoMaxOutput && !memo.has(md)) {
    while (memo.size > 0 && (memo.size >= MEMO_MAX || memoChars + html.length > memoBudget)) evictOldest();
    memo.set(md, html);
    memoChars += html.length;
  }
  return html;
}

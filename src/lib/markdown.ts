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
// tekstów nie zapamiętujemy.
const MEMO_MAX = 500;
const MEMO_MAX_INPUT = 20_000;
const memo = new Map<string, string>();

/** Tylko testy: czyści pamięć wyników. */
export function __resetMarkdownMemoForTests(): void {
  memo.clear();
}

/** Tylko testy: liczba zapamiętanych wyników. */
export function __markdownMemoSizeForTests(): number {
  return memo.size;
}

export async function renderMarkdown(md: string): Promise<string> {
  if (!md.trim()) return "";
  const cached = memo.get(md);
  if (cached !== undefined) return cached;
  const html = String(await processor.process(md));
  if (md.length <= MEMO_MAX_INPUT) {
    while (memo.size >= MEMO_MAX) memo.delete(memo.keys().next().value as string);
    memo.set(md, html);
  }
  return html;
}

import { SectionTitle } from "./accent-text";
import type { OpisContent } from "@/lib/event-sections";
import type { MarkdownLookup } from "@/lib/section-markdown";

export function SectionOpis({ content, eyebrow, md }: { content: OpisContent; eyebrow?: string; md: MarkdownLookup }) {
  const html = md(content.body ?? "");
  if (!html) return null;

  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-10">
      <SectionTitle heading={content.heading} eyebrow={eyebrow} className="mb-4 text-xl font-semibold" />
      <div
        className="event-markdown prose prose-neutral dark:prose-invert max-w-none"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </section>
  );
}

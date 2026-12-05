import { SectionTitle } from "./accent-text";
import type { OpisContent } from "@/lib/event-sections";
import { renderMarkdown } from "@/lib/markdown";

export async function SectionOpis({ content, eyebrow }: { content: OpisContent; eyebrow?: string }) {
  const html = await renderMarkdown(content.body ?? "");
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

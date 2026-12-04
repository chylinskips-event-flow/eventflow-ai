import { Quote } from "lucide-react";
import type { OpinieContent } from "@/lib/event-sections";

export function SectionOpinie({ content }: { content: OpinieContent }) {
  const items = (content.items ?? []).filter((i) => i.quote && i.author);
  if (!items.length) return null;

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10 md:py-14">
      {content.heading && <h2 className="mb-6 text-xl font-semibold">{content.heading}</h2>}
      <div className="grid gap-4 md:grid-cols-2">
        {items.map((item, i) => (
          <figure key={i} className="flex flex-col gap-4 rounded-2xl border bg-card p-6 shadow-xs">
            <Quote className="size-6 text-primary/60" aria-hidden="true" />
            <blockquote className="whitespace-pre-line text-base leading-relaxed">{item.quote}</blockquote>
            <figcaption className="mt-auto text-sm">
              <span className="font-semibold">{item.author}</span>
              {item.role && <span className="text-muted-foreground"> · {item.role}</span>}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

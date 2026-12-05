import { SectionTitle } from "./accent-text";
import type { TekstZdjecieContent } from "@/lib/event-sections";
import type { MarkdownLookup } from "@/lib/section-markdown";
import { cn } from "@/lib/utils";

export function SectionTekstZdjecie({ content, supabaseUrl, eyebrow, md }: { content: TekstZdjecieContent; supabaseUrl: string; eyebrow?: string; md: MarkdownLookup }) {
  const html = md(content.body ?? "");
  if (!html) return null;
  const image = content.images?.[0];
  const left = content.image_side === "left";

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10 md:py-14">
      <div className={cn("grid items-center gap-8", image && "md:grid-cols-2")}>
        <div className={cn("flex flex-col gap-4", image && left && "md:order-2")}>
          <SectionTitle heading={content.heading} eyebrow={eyebrow} className="text-2xl font-semibold tracking-tight" />
          <div className="event-markdown prose prose-neutral dark:prose-invert max-w-none" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
        {image && (
          <div className={cn("overflow-hidden rounded-2xl bg-muted", left && "md:order-1")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`${supabaseUrl}/storage/v1/object/public/event-sections/${image.storage_path}`}
              alt={image.alt || ""}
              className="aspect-[4/3] w-full object-cover"
              loading="lazy"
            />
          </div>
        )}
      </div>
    </section>
  );
}

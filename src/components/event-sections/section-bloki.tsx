import Link from "next/link";
import { Button } from "@/components/ui/button";
import { parseVideoUrl } from "@/lib/event-sections";
import type { MarkdownLookup } from "@/lib/section-markdown";
import { isBlockFilled, listItems, parseBlokiContent, type Block, type ButtonBlock, type ColumnsLayout } from "@/lib/section-blocks";
import { cn } from "@/lib/utils";
import { AccentText, SectionTitle } from "./accent-text";
import { ICON_MAP } from "./section-highlights";
import { MapCover } from "./map-cover";
import type { HighlightIcon } from "@/lib/event-sections";
import { Check, Quote } from "lucide-react";

const GRID: Record<ColumnsLayout, string> = {
  "1": "",
  "2": "md:grid-cols-2",
  "3": "md:grid-cols-3",
  "2-1": "md:grid-cols-[2fr_1fr]",
  "1-2": "md:grid-cols-[1fr_2fr]",
};

const isExternal = (href: string) => href.startsWith("http://") || href.startsWith("https://");

type Indexed<B extends Block = Block> = { block: B; index: number };

/** Kolejne przyciski w kolumnie → jedna grupa (tablica); pozostałe bloki pojedynczo. */
function groupButtons(col: Block[]): (Indexed | Indexed<ButtonBlock>[])[] {
  const out: (Indexed | Indexed<ButtonBlock>[])[] = [];
  col.forEach((block, index) => {
    const prev = out[out.length - 1];
    if (block.kind === "przycisk") {
      if (Array.isArray(prev)) prev.push({ block, index });
      else out.push([{ block, index }]);
    } else out.push({ block, index });
  });
  return out;
}

/** Sekcja „Własny układ”: kolumny z blokami ułożonymi przez organizatora. */
export function SectionBloki({ content, supabaseUrl, eyebrow, md }: { content: Record<string, unknown>; supabaseUrl: string; eyebrow?: string; md: MarkdownLookup }) {
  const parsed = parseBlokiContent(content);
  const pool = new Set(parsed.images.map((i) => i.storage_path));
  const usable = (b: Block) => isBlockFilled(b) && (b.kind !== "obraz" || pool.has(b.storage_path));
  const columns = parsed.columns.map((col) => col.filter(usable));
  if (!columns.some((col) => col.some((b) => b.kind !== "odstep"))) return null;

  const HeadingTag = parsed.heading ? "h3" : "h2";
  const rendered = columns.map((col) => col.map((b) => (b.kind === "tekst" ? md(b.text) : "")));

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10 md:py-14" data-section-bloki="">
      <SectionTitle heading={parsed.heading} eyebrow={eyebrow} className="text-2xl font-semibold tracking-tight md:text-3xl" wrapperClassName="mb-8" />
      <div className={cn("grid items-start gap-8", GRID[parsed.layout])}>
        {columns.map((col, ci) => (
          <div key={ci} className="flex min-w-0 flex-col gap-4">
            {groupButtons(col).map((group) => {
              if (Array.isArray(group)) {
                // Przyciski pod rząd stoją obok siebie (na wąskim ekranie zawijają się).
                return (
                  <div key={`${ci}-b${group[0].index}`} className="flex flex-wrap gap-3">
                    {group.map(({ block: b, index }) => (
                      <Button key={index} asChild size="lg" variant={b.variant === "obrys" ? "outline" : "default"}>
                        {isExternal(b.href) ? (
                          <a href={b.href} target="_blank" rel="noopener noreferrer">
                            {b.label}
                          </a>
                        ) : (
                          <Link href={b.href}>{b.label}</Link>
                        )}
                      </Button>
                    ))}
                  </div>
                );
              }
              const { block: b, index: bi } = group;
              const key = `${ci}-${bi}`;
              switch (b.kind) {
                case "naglowek":
                  return (
                    <HeadingTag
                      key={key}
                      className={cn(
                        "tracking-tight",
                        b.size === "duzy" ? "text-3xl font-bold md:text-4xl" : "text-xl font-semibold md:text-2xl",
                      )}
                    >
                      <AccentText text={b.text} />
                    </HeadingTag>
                  );
                case "tekst":
                  return (
                    <div
                      key={key}
                      className="event-markdown prose prose-neutral dark:prose-invert max-w-none"
                      dangerouslySetInnerHTML={{ __html: rendered[ci][bi] }}
                    />
                  );
                case "przycisk":
                  return null;
                case "obraz": {
                  const img = (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`${supabaseUrl}/storage/v1/object/public/event-sections/${b.storage_path}`}
                      alt={b.alt || ""}
                      className="w-full rounded-2xl bg-muted object-cover"
                      loading="lazy"
                    />
                  );
                  if (!b.href) return <div key={key}>{img}</div>;
                  return isExternal(b.href) ? (
                    <a key={key} href={b.href} target="_blank" rel="noopener noreferrer" className="block">
                      {img}
                    </a>
                  ) : (
                    <Link key={key} href={b.href} className="block">
                      {img}
                    </Link>
                  );
                }
                case "wideo": {
                  const video = parseVideoUrl(b.url);
                  if (!video) return null;
                  return (
                    <div key={key} className="relative aspect-video overflow-hidden rounded-2xl bg-muted shadow-sm">
                      <iframe
                        src={video.embedUrl}
                        title="Film"
                        className="absolute inset-0 size-full"
                        loading="lazy"
                        allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                      />
                    </div>
                  );
                }
                case "znaczek":
                  return (
                    <p
                      key={key}
                      className="w-fit rounded-full border border-primary/30 bg-primary/5 px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-primary [[data-section-align=srodek]_&]:mx-auto"
                    >
                      {b.text}
                    </p>
                  );
                case "cytat":
                  return (
                    <figure key={key} data-ev-card="" className="relative flex flex-col gap-3 rounded-2xl border bg-card p-6">
                      <Quote className="size-7 text-primary/40 [[data-section-align=srodek]_&]:mx-auto" aria-hidden />
                      <blockquote className="text-lg leading-relaxed text-foreground">{b.text}</blockquote>
                      {(b.author || b.role) && (
                        <figcaption className="text-sm">
                          {b.author && <span className="font-semibold">{b.author}</span>}
                          {b.author && b.role && <span className="text-muted-foreground"> · </span>}
                          {b.role && <span className="text-muted-foreground">{b.role}</span>}
                        </figcaption>
                      )}
                    </figure>
                  );
                case "lista": {
                  const Icon = (b.icon && ICON_MAP[b.icon as HighlightIcon]) || Check;
                  return (
                    <ul key={key} className="flex flex-col gap-3 text-left [[data-section-align=srodek]_&]:mx-auto [[data-section-align=srodek]_&]:w-fit">
                      {listItems(b.text).map((item, li) => (
                        <li key={li} className="flex items-start gap-3">
                          <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                            <Icon className="size-3.5" aria-hidden />
                          </span>
                          <span className="leading-relaxed">{item}</span>
                        </li>
                      ))}
                    </ul>
                  );
                }
                case "mapa":
                  return <MapCover key={key} address={b.address} label={b.label || undefined} />;
                case "odstep":
                  return <div key={key} aria-hidden className={b.size === "duzy" ? "h-12" : "h-4"} />;
              }
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

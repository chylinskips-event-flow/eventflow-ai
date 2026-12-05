import { parseStarAccent } from "@/lib/event-page-style";
import { cn } from "@/lib/utils";

/** Tekst nagłówka: fragmenty w *gwiazdkach* kursywą w kolorze wydarzenia. */
export function AccentText({ text }: { text: string }) {
  return (
    <>
      {parseStarAccent(text).map((p, i) =>
        p.accent ? (
          <em key={i} className="accent-word">
            {p.text}
          </em>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/**
 * Nagłówek sekcji dodatkowej: opcjonalny nadtytuł (mały napis wersalikami) i tytuł z akcentami.
 * Bez tytułu i nadtytułu nic nie renderuje.
 */
export function SectionTitle({
  heading,
  eyebrow,
  className,
  wrapperClassName,
  as: Tag = "h2",
}: {
  heading?: string;
  eyebrow?: string;
  className?: string;
  wrapperClassName?: string;
  as?: "h2" | "h3";
}) {
  if (!heading && !eyebrow) return null;
  return (
    <div className={cn("flex flex-col gap-2", wrapperClassName)} data-section-title="">
      {eyebrow && <p className="section-eyebrow text-xs font-semibold uppercase tracking-[0.18em] text-primary">{eyebrow}</p>}
      {heading && (
        <Tag className={cn("section-title", className)}>
          <AccentText text={heading} />
        </Tag>
      )}
    </div>
  );
}

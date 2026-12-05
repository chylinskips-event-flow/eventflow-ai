import { AccentText } from "@/components/event-sections/accent-text";
import { cn } from "@/lib/utils";

/** Nagłówek sekcji strony wydarzenia: krótki nadtytuł w kolorze organizatora i tytuł H2. */
export function SectionHeading({
  eyebrow,
  title,
  align = "left",
  className,
}: {
  eyebrow?: string;
  title: string;
  align?: "left" | "center";
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", align === "center" && "items-center text-center", className)}>
      {eyebrow && (
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">{eyebrow}</p>
      )}
      <h2 className="section-title text-2xl font-bold tracking-tight md:text-3xl">
        <AccentText text={title} />
      </h2>
    </div>
  );
}

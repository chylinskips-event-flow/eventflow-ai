import { SectionTitle } from "./accent-text";
import type { FaktyContent } from "@/lib/event-sections";
import { cn } from "@/lib/utils";

const COLS: Record<number, string> = {
  1: "",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-2 lg:grid-cols-4",
  5: "sm:grid-cols-3 lg:grid-cols-5",
  6: "sm:grid-cols-3 lg:grid-cols-6",
};

/** Pasek najważniejszych informacji: podpis wersalikami nad treścią, cienkie linie między kolumnami. */
export function SectionFakty({ content, eyebrow }: { content: FaktyContent; eyebrow?: string }) {
  const items = (content.items ?? []).filter((i) => i.label && i.value);
  if (!items.length) return null;

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-8 md:py-10">
      <SectionTitle heading={content.heading} eyebrow={eyebrow} className="text-xl font-semibold" wrapperClassName="mb-6" />
      <dl className={cn("grid grid-cols-2 border-y border-border/80", COLS[items.length])} data-fakty="">
        {items.map((item, i) => (
          <div key={i} className="fakty-item flex flex-col gap-1.5 px-4 py-5 first:pl-0 sm:px-5">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">{item.label}</dt>
            <dd className="text-sm font-medium leading-snug text-foreground sm:text-base">{item.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

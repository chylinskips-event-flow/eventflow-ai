import type { LiczbyContent } from "@/lib/event-sections";

export function SectionLiczby({ content }: { content: LiczbyContent }) {
  const items = (content.items ?? []).filter((i) => i.value && i.label);
  if (!items.length) return null;

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10 md:py-14">
      {content.heading && <h2 className="mb-6 text-center text-xl font-semibold">{content.heading}</h2>}
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
        {items.map((item, i) => (
          <div key={i} className="flex flex-col-reverse items-center rounded-2xl bg-primary/5 px-3 py-6 text-center">
            <dt className="mt-1 text-sm text-muted-foreground">{item.label}</dt>
            <dd className="text-3xl font-bold tracking-tight text-primary sm:text-4xl">{item.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

import type { LogotypyContent } from "@/lib/event-sections";

export function SectionLogotypy({ content, supabaseUrl }: { content: LogotypyContent; supabaseUrl: string }) {
  if (!content.images?.length) return null;

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10 md:py-14">
      {content.heading && <h2 className="mb-6 text-center text-xl font-semibold">{content.heading}</h2>}
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
        {content.images.map((logo, i) => {
          const inner = (
            <>
              <span className="flex h-20 w-full items-center justify-center rounded-xl bg-white p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`${supabaseUrl}/storage/v1/object/public/event-sections/${logo.storage_path}`}
                  alt={logo.alt || ""}
                  className="max-h-full max-w-full object-contain"
                  loading="lazy"
                />
              </span>
              {logo.alt && <span className="text-center text-sm text-muted-foreground">{logo.alt}</span>}
            </>
          );
          return (
            <li key={i}>
              {logo.url ? (
                <a
                  href={logo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-col items-center gap-2 rounded-xl border p-2 transition-colors hover:bg-muted/50"
                >
                  {inner}
                </a>
              ) : (
                <div className="flex flex-col items-center gap-2 rounded-xl border p-2">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

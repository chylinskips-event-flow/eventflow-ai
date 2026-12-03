import type { EventContentSection } from "@/lib/event-content";
import { cn } from "@/lib/utils";

export function ContentSections({
  sections,
}: {
  sections: EventContentSection[];
}) {
  return (
    <div className="flex flex-col gap-8">
      {sections.map((section) => (
        <div
          key={section.id}
          className={cn(
            "gap-6",
            section.image_url
              ? "grid grid-cols-1 items-center md:grid-cols-2 md:gap-8"
              : "flex flex-col",
          )}
        >
          {section.image_url && (
            <img
              src={section.image_url}
              alt={section.title}
              className="aspect-[4/3] w-full rounded-2xl object-cover shadow-sm"
            />
          )}
          <div className="flex flex-col gap-3">
            <h2 className="text-2xl font-bold tracking-tight md:text-3xl">{section.title}</h2>
            <p className="max-w-prose whitespace-pre-wrap text-base leading-relaxed text-foreground/80">
              {section.body}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

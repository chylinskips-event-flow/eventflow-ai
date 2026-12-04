import { parseVideoUrl, type WideoContent } from "@/lib/event-sections";

/** Film z YouTube (bez ciasteczek śledzących) albo Vimeo (dnt=1), proporcje 16:9. */
export function SectionWideo({ content }: { content: WideoContent }) {
  const video = content.url ? parseVideoUrl(content.url) : null;
  if (!video) return null;

  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-10">
      {content.heading && <h2 className="mb-4 text-xl font-semibold">{content.heading}</h2>}
      <div className="relative aspect-video overflow-hidden rounded-2xl bg-muted shadow-sm">
        <iframe
          src={video.embedUrl}
          title={content.heading || content.caption || "Film"}
          className="absolute inset-0 size-full"
          loading="lazy"
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      {content.caption && <p className="mt-2 text-sm text-muted-foreground">{content.caption}</p>}
    </section>
  );
}

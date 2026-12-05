import { SectionTitle } from "./accent-text";
import { VideoCover } from "./video-cover";
import { stripStarAccent } from "@/lib/event-page-style";
import { parseVideoUrl, type WideoContent } from "@/lib/event-sections";

/** Film z YouTube (bez ciasteczek śledzących) albo Vimeo (dnt=1), proporcje 16:9. */
export function SectionWideo({ content, eyebrow }: { content: WideoContent; eyebrow?: string }) {
  const video = content.url ? parseVideoUrl(content.url) : null;
  if (!video) return null;

  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-10">
      <SectionTitle heading={content.heading} eyebrow={eyebrow} className="mb-4 text-xl font-semibold" />
      <div className="relative aspect-video overflow-hidden rounded-2xl bg-muted shadow-sm">
        {content.cover_title ? (
          <VideoCover
            embedUrl={video.embedUrl}
            thumbnailUrl={video.provider === "youtube" ? `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg` : null}
            title={content.cover_title}
            subtitle={content.cover_subtitle}
          />
        ) : (
          <iframe
            src={video.embedUrl}
            title={stripStarAccent(content.heading || "") || content.caption || "Film"}
            className="absolute inset-0 size-full"
            loading="lazy"
            allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        )}
      </div>
      {content.caption && <p className="mt-2 text-sm text-muted-foreground">{content.caption}</p>}
    </section>
  );
}

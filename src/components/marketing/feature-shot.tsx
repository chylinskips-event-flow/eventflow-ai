import Image from "next/image";
import { cn } from "@/lib/utils";

/** Zrzut ekranu aplikacji w ramce: okno przeglądarki (panel) albo telefon (uczestnik). */
export function FeatureShot({
  src,
  alt,
  kind,
  className,
  priority,
}: {
  src: string;
  alt: string;
  kind: "desktop" | "phone";
  className?: string;
  priority?: boolean;
}) {
  if (kind === "phone") {
    return (
      <div className={cn("mx-auto w-full max-w-[260px]", className)}>
        <div className="overflow-hidden rounded-[2rem] border-[6px] border-neutral-900 bg-neutral-900 shadow-xl shadow-black/15">
          <Image src={src} alt={alt} width={640} height={1385} sizes="260px" className="h-auto w-full" priority={priority} />
        </div>
      </div>
    );
  }
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-card shadow-xl shadow-black/10", className)}>
      <div className="flex h-7 items-center gap-1.5 border-b bg-muted/60 px-3" aria-hidden="true">
        <span className="size-2.5 rounded-full bg-red-400/70" />
        <span className="size-2.5 rounded-full bg-amber-400/70" />
        <span className="size-2.5 rounded-full bg-emerald-400/70" />
      </div>
      <Image
        src={src}
        alt={alt}
        width={1600}
        height={1000}
        sizes="(min-width: 1024px) 640px, 100vw"
        className="h-auto w-full"
        priority={priority}
      />
    </div>
  );
}

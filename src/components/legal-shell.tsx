import Link from "next/link";
import { ArrowRight, FileText, ListOrdered } from "lucide-react";
import { Logo } from "@/components/logo";
import { LegalFooter } from "@/components/legal-footer";

export type LegalTocItem = { id: string; label: string };

/**
 * Rama dokumentów prawnych (polityka prywatności, regulamin): nagłówek z logo, tytuł
 * z wersją, spis treści (boczny na szerokim ekranie, rozwijany na telefonie) i treść w karcie.
 */
export function LegalShell({
  title,
  version,
  toc,
  other,
  children,
}: {
  title: string;
  version: string;
  toc: LegalTocItem[];
  /** Link do drugiego dokumentu. */
  other: { href: string; label: string };
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" aria-label="Eventro — strona główna">
            <Logo variant="adaptive" />
          </Link>
          <Link
            href={other.href}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            {other.label}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </header>

      <div className="border-b bg-background">
        <div className="mx-auto flex w-full max-w-6xl items-start gap-4 px-4 py-8 sm:px-6 sm:py-10">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <FileText className="size-6" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-bold tracking-tight text-balance sm:text-3xl">{title}</h1>
            <p className="text-sm text-muted-foreground">{version}</p>
          </div>
        </div>
      </div>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10">
        <nav aria-label="Spis treści" className="lg:sticky lg:top-20 lg:self-start">
          <details className="group rounded-2xl border bg-card lg:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
              <ListOrdered className="size-4 text-primary" aria-hidden="true" />
              Spis treści
              <span className="ml-auto text-xs text-muted-foreground group-open:hidden">{toc.length} sekcji</span>
            </summary>
            <TocList toc={toc} className="border-t px-2 py-2" />
          </details>
          <div className="max-lg:hidden">
            <p className="mb-2 px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Spis treści</p>
            <TocList toc={toc} />
          </div>
        </nav>

        <article className="rounded-2xl border bg-card px-5 py-6 shadow-sm sm:px-8 sm:py-8 [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:scroll-mt-20 [&_h2]:border-t [&_h2]:pt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2:first-child]:mt-0 [&_h2:first-child]:border-t-0 [&_h2:first-child]:pt-0 [&_ol]:mt-2 [&_ol]:list-decimal [&_ol]:space-y-1.5 [&_ol]:pl-5 [&_ol]:text-sm [&_ol]:leading-relaxed [&_p]:mt-2 [&_p]:text-sm [&_p]:leading-relaxed [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:space-y-1.5 [&_ul]:pl-5 [&_ul]:text-sm [&_ul]:leading-relaxed [&_li]:marker:text-muted-foreground [&_a]:font-medium [&_a]:text-primary [&_a]:underline-offset-4 hover:[&_a]:underline">
          {children}
        </article>
      </main>

      <LegalFooter />
    </div>
  );
}

function TocList({ toc, className }: { toc: LegalTocItem[]; className?: string }) {
  return (
    <ol className={className}>
      {toc.map((item) => (
        <li key={item.id}>
          <a
            href={`#${item.id}`}
            className="block rounded-lg px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {item.label}
          </a>
        </li>
      ))}
    </ol>
  );
}

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/#dla-kogo", label: "Dla kogo" },
  { href: "/funkcje", label: "Funkcje" },
  { href: "/#jak-to-dziala", label: "Jak to działa" },
  { href: "/cennik", label: "Cennik" },
  { href: "/kontakt", label: "Kontakt" },
] as const;

/**
 * Nagłówek stron marketingowych (strona główna, cennik): nowa osoba zaczyna od „Zacznij”
 * (wybór pakietu na cenniku), osoba z kontem — od „Zaloguj się”.
 */
export function MarketingHeader({ current }: { current?: "/cennik" | "/funkcje" | "/kontakt" }) {
  return (
    <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" aria-label="Eventro — strona główna" className="shrink-0">
          <Logo variant="adaptive" />
        </Link>
        <nav aria-label="Główne" className="hidden items-center gap-6 md:flex">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={current === item.href ? "page" : undefined}
              className={cn(
                "text-sm transition-colors hover:text-foreground",
                current === item.href ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/login">Zaloguj się</Link>
          </Button>
          <Button asChild size="sm">
            <Link href={current === "/cennik" ? "#pakiety" : "/cennik"}>
              Zacznij
              <ArrowRight className="size-4 max-sm:hidden" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>
    </header>
  );
}

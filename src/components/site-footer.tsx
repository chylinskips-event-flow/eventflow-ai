import Link from "next/link";
import { Logo } from "@/components/logo";

const COLUMNS: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: "Produkt",
    links: [
      { href: "/funkcje", label: "Funkcje" },
      { href: "/#dla-kogo", label: "Dla kogo" },
      { href: "/#jak-to-dziala", label: "Jak to działa" },
      { href: "/cennik", label: "Cennik" },
    ],
  },
  {
    title: "Eventro",
    links: [
      { href: "/kontakt", label: "Kontakt" },
      { href: "/login", label: "Zaloguj się" },
      { href: "/cennik", label: "Wypróbuj bezpłatnie" },
    ],
  },
  {
    title: "Informacje prawne",
    links: [
      { href: "/privacy", label: "Polityka prywatności" },
      { href: "/terms", label: "Regulamin" },
    ],
  },
];

// Rok z chwili budowania/startu serwera (strony marketingowe są statyczne).
const YEAR = new Date().getFullYear();

/** Stopka stron marketingowych (strona główna, funkcje, cennik, kontakt). */
export function SiteFooter() {
  return (
    <footer className="mt-16 border-t bg-card">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="flex flex-col gap-3">
          <Link href="/" aria-label="Eventro — strona główna" className="w-fit">
            <Logo variant="adaptive" />
          </Link>
          <p className="max-w-xs text-sm text-muted-foreground">
            Platforma do organizacji konferencji, szkoleń i meetupów: rejestracja, bilety, agenda, partnerzy i networking
            w jednym miejscu.
          </p>
        </div>
        {COLUMNS.map((col) => (
          <nav key={col.title} aria-label={col.title} className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold">{col.title}</h2>
            <ul className="flex flex-col gap-2 text-sm">
              {col.links.map((l) => (
                <li key={l.href + l.label}>
                  <Link href={l.href} className="text-muted-foreground transition-colors hover:text-foreground">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t">
        <p className="mx-auto w-full max-w-6xl px-4 py-5 text-xs text-muted-foreground sm:px-6">
          © {YEAR} Eventro. Wszelkie prawa zastrzeżone.
        </p>
      </div>
    </footer>
  );
}

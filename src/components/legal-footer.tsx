import Link from "next/link";

// Stopka z linkami prawnymi — trasy globalne (poza segmentem eventu).
// baseUrl: adres główny (https://eventro.pl), gdy strona działa na subdomenie wydarzenia,
// bo tam ścieżki względne trafiają do /e/{slug}/….
export function LegalFooter({ baseUrl = "" }: { baseUrl?: string }) {
  return (
    <footer className="mt-8 border-t py-6 text-center text-xs text-muted-foreground">
      <Link href={`${baseUrl}/privacy`} className="hover:underline">
        Polityka prywatności
      </Link>
      <span className="px-2">·</span>
      <Link href={`${baseUrl}/terms`} className="hover:underline">
        Regulamin
      </Link>
    </footer>
  );
}

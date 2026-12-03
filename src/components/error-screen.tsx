"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusScreen } from "@/components/status-screen";

/**
 * Wspólny ekran nieoczekiwanego błędu (error.tsx / global-error.tsx): polski komunikat,
 * ponowienie i kod błędu (digest) do odszukania w logach serwera — bez treści błędu,
 * która na produkcji i tak jest ukryta.
 */
export function ErrorScreen({
  error,
  onRetry,
  homeHref = "/",
  showLogo = true,
}: {
  error: Error & { digest?: string };
  onRetry: () => void;
  /** null = bez przycisku powrotu (np. strona wydarzenia pod marką organizatora). */
  homeHref?: string | null;
  showLogo?: boolean;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <StatusScreen
      icon={TriangleAlert}
      tone="warning"
      title="Coś poszło nie tak"
      showLogo={showLogo}
      actions={
        <>
          <Button size="lg" onClick={onRetry}>
            <RotateCcw className="size-4" aria-hidden="true" />
            Spróbuj ponownie
          </Button>
          {homeHref && (
            <Button asChild size="lg" variant="outline">
              <Link href={homeHref}>Strona główna</Link>
            </Button>
          )}
        </>
      }
      note={error.digest ? <>Kod błędu: <code className="font-mono">{error.digest}</code></> : undefined}
    >
      <p>
        Nie udało się wyświetlić tej strony. Spróbuj ponownie za chwilę — jeśli problem się powtarza,
        przekaż nam kod błędu podany poniżej.
      </p>
    </StatusScreen>
  );
}

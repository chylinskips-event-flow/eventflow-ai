import type { Metadata } from "next";
import Link from "next/link";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusScreen } from "@/components/status-screen";

export const metadata: Metadata = { title: "Nie znaleziono strony", robots: { index: false } };

// Nieistniejący adres w całej aplikacji (poza stronami wydarzeń, które mają własny komunikat).
export default function NotFound() {
  return (
    <StatusScreen
      icon={Compass}
      title="Nie znaleziono strony"
      actions={
        <Button asChild size="lg">
          <Link href="/">Strona główna</Link>
        </Button>
      }
    >
      <p>Adres jest nieprawidłowy albo strona została usunięta. Sprawdź link i spróbuj ponownie.</p>
    </StatusScreen>
  );
}

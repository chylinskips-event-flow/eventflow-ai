import type { Metadata } from "next";
import { PauseCircle } from "lucide-react";
import { signOut } from "@/app/(organizer)/actions";
import { Button } from "@/components/ui/button";
import { StatusScreen } from "@/components/status-screen";

export const metadata: Metadata = { title: "Konto zawieszone", robots: { index: false } };

export default function SuspendedPage() {
  return (
    <StatusScreen
      icon={PauseCircle}
      tone="warning"
      title="Konto zawieszone"
      actions={
        <form action={signOut} className="flex flex-col">
          <Button type="submit" variant="outline" size="lg">
            Wyloguj
          </Button>
        </form>
      }
    >
      <p>
        Dostęp do panelu organizatora został wstrzymany. Jeśli uważasz, że to pomyłka,
        skontaktuj się z nami.
      </p>
    </StatusScreen>
  );
}

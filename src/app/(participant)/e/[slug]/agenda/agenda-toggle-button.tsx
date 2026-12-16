"use client";

import { useState, useTransition } from "react";
import { toggleAgendaItem } from "./actions";
import { Button } from "@/components/ui/button";

const NETWORK_ERROR = "Brak połączenia. Spróbuj ponownie.";

export function AgendaToggleButton({
  slug,
  sessionId,
  initialInAgenda,
}: {
  slug: string;
  sessionId: string;
  initialInAgenda: boolean;
}) {
  const [inAgenda, setInAgenda] = useState(initialInAgenda);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleClick() {
    setError(null);
    const next = !inAgenda;
    setInAgenda(next); // optimistic — reaguje natychmiast, nie czeka na round-trip

    startTransition(async () => {
      let result: Awaited<ReturnType<typeof toggleAgendaItem>>;
      try {
        result = await toggleAgendaItem(slug, sessionId);
      } catch {
        // Zerwane połączenie / błąd serwera: cofamy zmianę zamiast wywalać ekran błędu.
        setInAgenda(!next);
        setError(NETWORK_ERROR);
        return;
      }
      if (result.status === "error") {
        setInAgenda(!next); // revert przy błędzie
        setError(result.message ?? "Nie udało się zaktualizować agendy.");
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <Button
        size="sm"
        variant={inAgenda ? "secondary" : "outline"}
        onClick={handleClick}
        disabled={isPending}
        aria-pressed={inAgenda}
        className={inAgenda ? "rounded-full text-primary" : "rounded-full"}
      >
        {inAgenda ? "✓ W mojej agendzie" : "+ Dodaj do mojej agendy"}
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

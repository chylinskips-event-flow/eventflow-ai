"use client";

import { useState, useTransition } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { updateNetworkingVisibility } from "./actions";

export function NetworkingToggle({
  slug,
  initialVisible,
}: {
  slug: string;
  initialVisible: boolean;
}) {
  const [visible, setVisible] = useState(initialVisible);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleChange(checked: boolean) {
    // Optymistycznie aktualizujemy UI od razu, zapis idzie w tle. Gdy się nie uda — wracamy i mówimy o tym.
    const previous = visible;
    setVisible(checked);
    setError(null);
    startTransition(async () => {
      try {
        const result = await updateNetworkingVisibility(slug, checked);
        if (!result.ok) {
          setVisible(previous);
          setError(result.message);
        }
      } catch {
        setVisible(previous);
        setError("Brak połączenia. Spróbuj ponownie.");
      }
    });
  }

  return (
    <div className="flex items-start gap-3">
      <Checkbox
        id="networking_visible"
        checked={visible}
        onCheckedChange={(checked) => handleChange(checked === true)}
        disabled={isPending}
        className="mt-1"
      />
      <div className="flex flex-col gap-1">
        <Label htmlFor="networking_visible" className="font-normal">
          Pokaż mój profil innym uczestnikom
        </Label>
        <p className="text-sm text-muted-foreground">
          Gdy wyłączone, Twoje dane nie będą widoczne dla innych uczestników na
          liście networkingowej.
        </p>
        {isPending && (
          <p className="text-xs text-muted-foreground">Zapisywanie…</p>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

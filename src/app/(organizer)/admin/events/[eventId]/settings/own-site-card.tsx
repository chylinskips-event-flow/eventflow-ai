"use client";

import { useState, useTransition } from "react";
import { Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { saveExternalSite, type SiteFormState } from "./site-actions";

/**
 * „Mam własną stronę wydarzenia”: adres strony organizatora. Strona w Eventro działa dalej
 * (panel uczestnika, agenda, prelegenci), a linki „Oficjalna strona wydarzenia” prowadzą na ten adres.
 */
export function OwnSiteCard({ eventId, initialUrl }: { eventId: string; initialUrl: string | null }) {
  const [enabled, setEnabled] = useState(Boolean(initialUrl));
  const [url, setUrl] = useState(initialUrl ?? "");
  const [state, setState] = useState<SiteFormState>({ status: "idle" });
  const [isPending, startTransition] = useTransition();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => setState(await saveExternalSite(eventId, { status: "idle" }, formData)));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-xs">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Globe className="size-4" aria-hidden="true" />
          </span>
          <div>
            <Label htmlFor="own_site" className="text-sm font-semibold">
              Mam własną stronę wydarzenia
            </Label>
            <p className="text-sm text-muted-foreground">
              Zapisy, bilety i informacje o wydarzeniu prowadzisz na swojej stronie. Strona w Eventro działa dalej
              jako aplikacja uczestnika: bilet, agenda, prelegenci, networking.
            </p>
          </div>
        </div>
        <Switch id="own_site" name="own_site" checked={enabled} onCheckedChange={setEnabled} />
      </div>
      {enabled && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="external_site_url">Adres Twojej strony wydarzenia</Label>
          <Input
            id="external_site_url"
            name="external_site_url"
            inputMode="url"
            placeholder="https://twojafirma.pl/wydarzenie"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            required
            className="h-11"
          />
          <p className="text-xs text-muted-foreground">
            Linki „Oficjalna strona wydarzenia” w Eventro prowadzą na ten adres. Na liście przygotowań program i wygląd
            strony w Eventro stają się opcjonalne.
          </p>
        </div>
      )}
      {state.status !== "idle" && (
        <p role={state.status === "error" ? "alert" : "status"} className={state.status === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
          {state.message}
        </p>
      )}
      <Button type="submit" variant="outline" disabled={isPending} className="w-fit">
        {isPending ? "Zapisywanie..." : "Zapisz"}
      </Button>
    </form>
  );
}

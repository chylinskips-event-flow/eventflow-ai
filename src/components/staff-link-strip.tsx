"use client";

import { useState } from "react";
import { Check, Copy, Link2, RefreshCw, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Pasek „Link dla obsługi” na dole karty posiłku / wejścia: stan linku i akcje
 * (kopiuj, nowy link, wyłącz albo utwórz). Kto ma link, obsługuje stanowisko bez konta.
 */
export function StaffLinkStrip({
  staffUrl,
  pending,
  onRenew,
  onDisable,
}: {
  staffUrl: string | null;
  pending: boolean;
  onRenew: () => void;
  onDisable: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!staffUrl) return;
    try {
      await navigator.clipboard.writeText(staffUrl);
    } catch {
      /* ignore */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="flex flex-col gap-2 border-t bg-muted/30 px-4 py-3 sm:flex-row sm:items-center sm:px-5">
      <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${staffUrl ? "bg-emerald-500" : "bg-muted-foreground/40"}`}
        />
        <span className="font-medium whitespace-nowrap">Link dla obsługi</span>
        <span
          className="truncate text-muted-foreground"
          title={staffUrl ? "Obsługa otwiera link na telefonie — bez zakładania konta." : undefined}
        >
          {staffUrl ? "· aktywny" : "· wyłączony"}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {staffUrl ? (
          <>
            <Button size="sm" variant="outline" onClick={handleCopy} className="bg-card max-sm:flex-1">
              {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
              {copied ? "Skopiowano" : "Kopiuj link obsługi"}
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={onRenew} title="Nowy link — stary przestanie działać">
              <RefreshCw className="size-4" />
              <span className="max-sm:sr-only">Nowy link</span>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={onDisable}
              title="Wyłącz link"
              className="text-muted-foreground hover:text-destructive"
            >
              <ShieldOff className="size-4" />
              <span className="max-sm:sr-only">Wyłącz link</span>
            </Button>
          </>
        ) : (
          <Button size="sm" variant="outline" disabled={pending} onClick={onRenew} className="bg-card max-sm:flex-1">
            <Link2 className="size-4" />
            Utwórz link obsługi
          </Button>
        )}
      </div>
    </div>
  );
}

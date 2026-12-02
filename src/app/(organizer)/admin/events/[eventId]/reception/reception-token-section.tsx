"use client";

import { useState, useTransition } from "react";
import { Copy, Check, RefreshCw, ShieldOff, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildEventApexUrl } from "@/lib/event-url";
import {
  organizerGenerateReceptionToken,
  organizerRevokeReceptionToken,
} from "./actions";

interface ReceptionTokenSectionProps {
  eventId: string;
  receptionToken: string | null;
  eventSlug: string;
  origin: string;
  /** Tryb kompaktowy — przyciski w jednej linii, bez tytułu/opisu (do sticky nagłówka) */
  compact?: boolean;
}

function buildReceptionUrl(slug: string, origin: string, token: string): string {
  return `${buildEventApexUrl(slug, origin)}/recepcja/${token}`;
}

export function ReceptionTokenSection({
  eventId,
  receptionToken: initialToken,
  eventSlug,
  origin,
  compact = false,
}: ReceptionTokenSectionProps) {
  const [token, setToken] = useState(initialToken);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  const receptionUrl = token ? buildReceptionUrl(eventSlug, origin, token) : null;

  function handleGenerate() {
    startTransition(async () => {
      const newToken = await organizerGenerateReceptionToken(eventId);
      setToken(newToken);
    });
  }

  function handleRevoke() {
    startTransition(async () => {
      await organizerRevokeReceptionToken(eventId);
      setToken(null);
    });
  }

  async function handleCopy() {
    if (!receptionUrl) return;
    try { await navigator.clipboard.writeText(receptionUrl); } catch { /* ignore */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  // ─── Tryb kompaktowy (sticky nagłówek) ───────────────────────────────────
  if (compact) {
    if (!receptionUrl) {
      return (
        <Button
          variant="outline"
          onClick={handleGenerate}
          disabled={pending}
          title="Generuj link dla obsługi recepcji"
          className="flex-1 sm:flex-none"
        >
          <Link2 className="size-4" />
          {pending ? "…" : "Link recepcji"}
        </Button>
      );
    }
    return (
      <div className="flex flex-1 items-center gap-1 sm:flex-none">
        <Button
          variant="outline"
          onClick={handleCopy}
          disabled={pending}
          title={receptionUrl}
          className="flex-1 sm:flex-none"
        >
          {copied ? (
            <Check className="size-4 text-green-600" />
          ) : (
            <Copy className="size-4" />
          )}
          {copied ? "Skopiowano" : "Kopiuj link"}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleGenerate}
          disabled={pending}
          title="Generuj nowy link (unieważnia stary)"
          aria-label="Generuj nowy link recepcji"
          className="text-muted-foreground"
        >
          <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleRevoke}
          disabled={pending}
          title="Odwołaj link recepcji"
          aria-label="Odwołaj link recepcji"
          className="text-destructive hover:text-destructive"
        >
          <ShieldOff className="size-4" />
        </Button>
      </div>
    );
  }

  // ─── Tryb pełny (klasyczna sekcja poniżej listy) ────────────────────────
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-semibold">Link dla obsługi</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Kto ma ten link, może meldować uczestników. Nie udostępniaj publicznie.
        </p>
      </div>

      {receptionUrl ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
            <Link2 className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {receptionUrl}
            </span>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopy}
              className="flex-1"
              disabled={pending}
            >
              {copied ? (
                <Check className="mr-1.5 size-4 text-green-600" />
              ) : (
                <Copy className="mr-1.5 size-4" />
              )}
              {copied ? "Skopiowano" : "Kopiuj link"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleGenerate}
              disabled={pending}
              title="Generuj nowy link (unieważnia stary)"
            >
              <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleRevoke}
              disabled={pending}
              title="Usuń link recepcji"
              className="text-destructive hover:text-destructive"
            >
              <ShieldOff className="size-4" />
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          onClick={handleGenerate}
          disabled={pending}
          className="w-full"
        >
          <Link2 className="mr-2 size-4" />
          {pending ? "Generowanie…" : "Generuj link recepcji"}
        </Button>
      )}
    </div>
  );
}

import Link from "next/link";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/** Ekran po wizycie na stoisku (nowa wizyta albo już zaliczona) — wspólny wygląd. */
export function BoothResult({
  title,
  points,
  extra,
  note,
  backHref,
  muted = false,
}: {
  title: string;
  /** Duży napis z punktami (np. „+50 pkt”) albo null. */
  points?: React.ReactNode;
  extra?: React.ReactNode;
  note?: React.ReactNode;
  backHref: string;
  /** Już zaliczone — spokojniejszy kolor znacznika. */
  muted?: boolean;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
        <span
          className={
            muted
              ? "flex size-16 items-center justify-center rounded-full bg-muted text-muted-foreground"
              : "flex size-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30"
          }
        >
          <Check className="size-8" strokeWidth={3} aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="text-xl font-semibold">{title}</p>
          {points}
          {extra}
        </div>
        {note && <p className="max-w-sm text-sm text-muted-foreground">{note}</p>}
        <Button asChild variant="outline">
          <Link href={backHref}>Wróć do wydarzenia</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

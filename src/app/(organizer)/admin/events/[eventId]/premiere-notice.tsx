import Link from "next/link";
import { EyeOff } from "lucide-react";
import { isPartnersVisible, isProgramVisible, type PremiereFields, type PremiereKind } from "@/lib/event-stages";

/**
 * Pasek w panelu organizatora: treść czeka na premierę etapu (event-stages.ts), więc uczestnicy
 * i goście jej jeszcze nie widzą. Link prowadzi do etapów na pulpicie.
 */
export function PremiereNotice({
  eventId,
  event,
  kind,
}: {
  eventId: string;
  event: PremiereFields;
  kind: PremiereKind;
}) {
  const visible = kind === "program" ? isProgramVisible(event) : isPartnersVisible(event);
  if (visible) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
      <EyeOff className="size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        {kind === "program"
          ? "Agenda i prelegenci są ukryci przed uczestnikami do premiery etapu „Program”."
          : "Partnerzy są ukryci przed uczestnikami do premiery etapu „Partnerzy i atrakcje”."}
      </p>
      <Link href={`/admin/events/${eventId}`} className="font-medium text-primary underline-offset-4 hover:underline">
        Etapy na pulpicie
      </Link>
    </div>
  );
}

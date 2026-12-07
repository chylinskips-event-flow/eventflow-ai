import Link from "next/link";
import { ExternalLink } from "lucide-react";
import type { PlatformEvent } from "@/lib/platform-data";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PlatformActionForm } from "./action-form";
import { suspendEvent, unsuspendEvent } from "./actions";
import { formatDate } from "./plan-badge";

const STATUS: Record<
  string,
  { label: string; variant: "secondary" | "success" | "indigo" }
> = {
  draft: { label: "Szkic", variant: "secondary" },
  published: { label: "Opublikowany", variant: "success" },
  live: { label: "Na żywo", variant: "indigo" },
  completed: { label: "Zakończony", variant: "secondary" },
  archived: { label: "Zarchiwizowany", variant: "secondary" },
};

/** Tabela eventów z zawieszaniem — używana na liście eventów i w szczegółach organizacji. */
export function PlatformEventTable({
  events,
  showOrganization = true,
}: {
  events: PlatformEvent[];
  showOrganization?: boolean;
}) {
  if (events.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground">
        Brak eventów.
      </p>
    );
  }

  return (
    <>
      {/* Telefon: karty zamiast tabeli na 820 px. */}
      <ul className="flex flex-col gap-2 md:hidden">
        {events.map((e) => (
          <li
            key={e.id}
            className={cn(
              "flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs",
              (e.suspension || e.organization_suspended) &&
                "border-destructive/30 bg-destructive/5",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <a
                  href={`/e/${e.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline"
                >
                  {e.name}
                  <ExternalLink
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </a>
                <p className="text-xs text-muted-foreground">
                  {formatDate(e.starts_at)}
                  {showOrganization && (
                    <>
                      {" · "}
                      <Link
                        href={`/admin/platform/organizations/${e.organization_id}`}
                        className="underline-offset-4 hover:underline"
                      >
                        {e.organization_name}
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <Badge
                variant={STATUS[e.status]?.variant ?? "secondary"}
                className="shrink-0"
              >
                {STATUS[e.status]?.label ?? e.status}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground tabular-nums">
                {e.attendees}
              </span>{" "}
              uczestników ·{" "}
              <span className="font-medium text-foreground tabular-nums">
                {e.tickets}
              </span>{" "}
              biletów
            </p>
            <Moderation event={e} />
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto rounded-2xl border bg-card shadow-xs md:block">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-medium">Event</th>
              {showOrganization && (
                <th className="px-4 py-2.5 font-medium">Organizacja</th>
              )}
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5 font-medium text-right">Uczestnicy</th>
              <th className="px-4 py-2.5 font-medium text-right">Bilety</th>
              <th className="px-4 py-2.5 font-medium">Moderacja</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {events.map((e) => (
              <tr
                key={e.id}
                className={
                  e.suspension || e.organization_suspended
                    ? "bg-destructive/5 align-top"
                    : "align-top"
                }
              >
                <td className="px-4 py-3">
                  <a
                    href={`/e/${e.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline"
                  >
                    {e.name}
                    <ExternalLink
                      className="size-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </a>
                  <div className="text-xs text-muted-foreground">
                    {formatDate(e.starts_at)}
                  </div>
                </td>
                {showOrganization && (
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/platform/organizations/${e.organization_id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {e.organization_name}
                    </Link>
                  </td>
                )}
                <td className="px-4 py-3">
                  <Badge variant={STATUS[e.status]?.variant ?? "secondary"}>
                    {STATUS[e.status]?.label ?? e.status}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {e.attendees}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {e.tickets}
                </td>
                <td className="px-4 py-3">
                  <Moderation event={e} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Moderation({ event: e }: { event: PlatformEvent }) {
  return e.suspension ? (
    <div className="flex flex-col gap-2">
      <span>
        <Badge variant="destructive">zawieszony</Badge>
        <span className="ml-2 text-xs text-muted-foreground">
          {e.suspension.reason}
        </span>
      </span>
      <PlatformActionForm
        action={unsuspendEvent.bind(null, e.id)}
        submitLabel="Przywróć"
        variant="outline"
      />
    </div>
  ) : e.organization_suspended ? (
    <span className="text-xs text-muted-foreground">
      Niedostępny (organizacja zawieszona)
    </span>
  ) : (
    <PlatformActionForm
      action={suspendEvent.bind(null, e.id)}
      submitLabel="Zawieś"
      variant="destructive"
      confirm={`Zawiesić event „${e.name}”? Strona publiczna przestanie działać.`}
      className="flex-row items-start gap-2"
    >
      <Input
        name="reason"
        placeholder="Powód zawieszenia"
        required
        maxLength={500}
      />
    </PlatformActionForm>
  );
}

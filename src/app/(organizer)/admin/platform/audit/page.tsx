import Link from "next/link";
import { Eye, ScrollText, ShieldAlert, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { requireSuperAdmin } from "@/lib/platform-admin";
import { listAuditLog } from "@/lib/platform-data";
import { cn } from "@/lib/utils";
import { formatDateTime } from "../plan-badge";
import { PlatformHeading } from "../platform-heading";

const ACTION_LABELS: Record<string, string> = {
  view_organizations: "Podgląd listy organizacji",
  view_events: "Podgląd listy eventów",
  view_organization: "Podgląd organizacji",
  set_plan_override: "Nadanie / zmiana override planu",
  remove_plan_override: "Zdjęcie override planu",
  set_plan_selection: "Zmiana wybranego pakietu",
  clear_plan_selection: "Usunięcie wybranego pakietu",
  set_inquiry_status: "Zmiana statusu zapytania",
  suspend_organization: "Zawieszenie konta",
  unsuspend_organization: "Odwieszenie konta",
  suspend_event: "Zawieszenie eventu",
  unsuspend_event: "Przywrócenie eventu",
};

const TARGET_LABELS: Record<string, string> = {
  platform: "Platforma",
  organization: "Organizacja",
  event: "Event",
  inquiry: "Zapytanie",
};

/** Rodzaj akcji → ikona i kolor (podgląd / zmiana planu / blokada / zdjęcie blokady). */
function actionKind(action: string) {
  if (action.startsWith("view_")) return { icon: Eye, className: "bg-muted text-muted-foreground" };
  if (action.startsWith("unsuspend_")) return { icon: ShieldCheck, className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300" };
  if (action.startsWith("suspend_")) return { icon: ShieldAlert, className: "bg-destructive/10 text-destructive" };
  return { icon: SlidersHorizontal, className: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300" };
}

function formatDetail(value: unknown) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export default async function PlatformAuditPage() {
  await requireSuperAdmin();
  const entries = await listAuditLog(200);

  return (
    <>
      <PlatformHeading icon={ScrollText} title="Audyt" description="Ostatnie 200 akcji operatorów, od najnowszej." />
      {entries.length === 0 ? (
        <p className="rounded-2xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          Brak wpisów.
        </p>
      ) : (
        <ol className="flex flex-col divide-y overflow-hidden rounded-2xl border bg-card shadow-xs">
          {entries.map((e) => {
            const kind = actionKind(e.action);
            const Icon = kind.icon;
            const details = Object.entries(e.details ?? {});
            return (
              <li key={e.id} className="flex gap-3 p-4">
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", kind.className)}>
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <p className="font-medium">{ACTION_LABELS[e.action] ?? e.action}</p>
                    <time dateTime={e.created_at} className="text-xs whitespace-nowrap text-muted-foreground">
                      {formatDateTime(e.created_at)}
                    </time>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {e.actor_email ?? "—"}
                    {e.target_type && (
                      <>
                        {" · "}
                        {TARGET_LABELS[e.target_type] ?? e.target_type}
                        {e.target_id &&
                          (e.target_type === "organization" ? (
                            <Link
                              href={`/admin/platform/organizations/${e.target_id}`}
                              className="ml-1 font-mono text-xs text-foreground underline-offset-4 hover:underline"
                            >
                              {e.target_id.slice(0, 8)}
                            </Link>
                          ) : (
                            <span className="ml-1 font-mono text-xs" title={e.target_id}>
                              {e.target_id.slice(0, 8)}
                            </span>
                          ))}
                      </>
                    )}
                  </p>
                  {details.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5 pt-0.5">
                      {details.map(([k, v]) => (
                        <li key={k} className="max-w-full rounded-md bg-muted px-2 py-0.5 text-xs break-all">
                          <span className="text-muted-foreground">{k}:</span> {formatDetail(v)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

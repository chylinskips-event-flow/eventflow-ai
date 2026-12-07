import Link from "next/link";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { BookOpen, ChevronLeft, Code2, Lock } from "lucide-react";
import { getOwnOrganization } from "@/lib/organizations";
import { featureGate } from "@/lib/entitlements";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getOrigin } from "@/lib/request-origin";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { OrganizerTopBar } from "../organizer-top-bar";
import { RevokeApiKeyButton } from "./api-key-forms";
import { ApiWorkbench } from "./api-workbench";

export const metadata = { title: "API" };

type KeyRow = {
  id: string;
  name: string;
  key_prefix: string;
  can_write: boolean;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

const ENDPOINTS: { method: "GET" | "POST"; path: string; text: string }[] = [
  { method: "GET", path: "/events", text: "Wydarzenia organizacji. Filtr ?status=published itd." },
  { method: "GET", path: "/events/{id}", text: "Wydarzenie z liczbą zatwierdzonych, oczekujących i obecnych." },
  { method: "GET", path: "/events/{id}/attendees", text: "Uczestnicy. Filtry: ?status, ?checked_in=true|false, ?created_since=ISO, ?email." },
  { method: "POST", path: "/events/{id}/attendees", text: "Dodanie uczestnika (klucz z zapisem). Ten sam e-mail nie tworzy duplikatu." },
  { method: "GET", path: "/events/{id}/sessions", text: "Agenda z prelegentami." },
  { method: "GET", path: "/events/{id}/ticket-types", text: "Typy biletów, ceny w groszach." },
  { method: "GET", path: "/events/{id}/orders", text: "Zamówienia z pozycjami, kwoty w groszach. Filtr ?status=paid." },
];

function formatDate(iso: string | null) {
  return iso
    ? new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" }).format(new Date(iso))
    : "—";
}

/** Klucze API organizacji i dokumentacja. */
export default async function ApiPage() {
  const [organization, supabase] = await Promise.all([getOwnOrganization("owner"), createClient()]);
  // Klucze API — wyłącznie właściciel organizacji.
  if (!organization) redirect("/admin");
  const [{ data: auth }, gate, requestHeaders] = await Promise.all([
    supabase.auth.getUser(),
    featureGate(organization.id, "api"),
    headers(),
  ]);
  const admin = createAdminClient();
  const { data: eventRows } = await admin
    .from("events")
    .select("id, name")
    .eq("organization_id", organization.id)
    .is("deleted_at", null)
    .order("starts_at", { ascending: false, nullsFirst: false })
    .limit(100);
  const events = (eventRows ?? []) as { id: string; name: string }[];
  const { data } = await admin
    .from("organization_api_keys")
    .select("id, name, key_prefix, can_write, created_at, last_used_at, revoked_at")
    .eq("organization_id", organization.id)
    .order("revoked_at", { ascending: true, nullsFirst: true })
    .order("created_at", { ascending: false });
  const keys = (data ?? []) as KeyRow[];

  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
  const base = `${root ? `https://${root}` : getOrigin(requestHeaders)}/api/v1`;

  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <OrganizerTopBar email={auth.user?.email} />
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-col gap-3">
          <Link href="/admin" className="inline-flex w-fit items-center gap-1 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground">
            <ChevronLeft className="size-4" aria-hidden="true" />
            Twoje wydarzenia
          </Link>
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Code2 className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight">API</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Połącz Eventro z CRM-em, formularzem albo arkuszem: odczyt wydarzeń, uczestników, agendy i zamówień oraz
                dodawanie uczestników.
              </p>
            </div>
          </div>
        </div>

        {!gate.ok ? (
          <section className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2 text-sm">
              <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {gate.message}
            </p>
            <Button asChild variant="outline" className="shrink-0">
              <Link href="/kontakt?pakiet=enterprise">Porozmawiajmy o Enterprise</Link>
            </Button>
          </section>
        ) : (
          <ApiWorkbench
            events={events}
            baseUrl={base}
            keysList={
              <>
                {keys.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nie masz jeszcze kluczy.</p>
                ) : (
                  <ul className="flex flex-col divide-y overflow-hidden rounded-xl border">
                    {keys.map((k) => (
                      <li key={k.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 text-sm">
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{k.name}</span>
                            <Badge variant={k.can_write ? "warning" : "secondary"}>{k.can_write ? "odczyt i zapis" : "odczyt"}</Badge>
                            {k.revoked_at && <Badge variant="outline">unieważniony</Badge>}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">{k.key_prefix}…</span>
                          <span className="text-xs text-muted-foreground">
                            Utworzony {formatDate(k.created_at)} · ostatnio użyty {formatDate(k.last_used_at)}
                          </span>
                        </div>
                        {!k.revoked_at && <RevokeApiKeyButton keyId={k.id} name={k.name} />}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            }
          />
        )}

        <section aria-labelledby="docs-heading" className="flex flex-col gap-5 rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
          <h2 id="docs-heading" className="flex items-center gap-2 font-semibold">
            <BookOpen className="size-4 text-primary" aria-hidden="true" />
            Dokumentacja
          </h2>
          <div className="flex flex-col gap-2 text-sm">
            <p>
              Adres: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{base}</code>
            </p>
            <p>
              Każde zapytanie z nagłówkiem{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">Authorization: Bearer evk_…</code>. Odpowiedzi w JSON,
              daty w ISO 8601 (UTC), kwoty w groszach. Listy mają{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">?limit=</code> (do 200) i{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">?offset=</code> oraz pole{" "}
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">pagination</code>.
            </p>
          </div>

          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[560px] text-sm">
              <caption className="sr-only">Dostępne zapytania</caption>
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Metoda</th>
                  <th className="px-3 py-2 font-medium">Ścieżka</th>
                  <th className="px-3 py-2 font-medium">Opis</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {ENDPOINTS.map((e) => (
                  <tr key={`${e.method} ${e.path}`}>
                    <td className="px-3 py-2">
                      <Badge variant={e.method === "POST" ? "warning" : "indigo"}>{e.method}</Badge>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{e.path}</td>
                    <td className="px-3 py-2 text-muted-foreground">{e.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Przykład: uczestnicy obecni na wydarzeniu</h3>
            <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 text-xs leading-relaxed text-slate-100">
              <code>{`curl "${base}/events/{id}/attendees?checked_in=true&limit=100" \\
  -H "Authorization: Bearer evk_..."`}</code>
            </pre>
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Przykład: dodanie uczestnika z wysłaniem biletu</h3>
            <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 text-xs leading-relaxed text-slate-100">
              <code>{`curl -X POST "${base}/events/{id}/attendees" \\
  -H "Authorization: Bearer evk_..." \\
  -H "Content-Type: application/json" \\
  -d '{"email":"anna@firma.pl","first_name":"Anna","last_name":"Nowak","company":"Firma","send_ticket":true}'`}</code>
            </pre>
            <p className="text-xs text-muted-foreground">
              Odpowiedź 201 z uczestnikiem (status „approved”). Gdy ten e-mail jest już zapisany: 200 i{" "}
              <code className="font-mono">created: false</code>. Uczestnik z API nie pojawia się w networkingu, dopóki sam nie
              uzupełni profilu.
            </p>
          </div>
          <div className="flex flex-col gap-1 text-sm">
            <h3 className="font-medium">Błędy i limity</h3>
            <p className="text-muted-foreground">
              Błąd to <code className="font-mono text-xs">{`{"error":{"code","message"}}`}</code>. Kody: 401 (zły klucz), 403 (brak
              uprawnienia lub pakietu), 404 (brak wydarzenia), 400 (błędne dane), 422 (limit uczestników z pakietu), 429 (ponad 120
              zapytań na minutę na klucz).
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

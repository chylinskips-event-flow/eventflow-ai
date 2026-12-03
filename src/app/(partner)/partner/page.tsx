import Link from "next/link";
import { redirect } from "next/navigation";
import { Building2, Calendar, ChevronRight, LogOut, Store } from "lucide-react";
import {
  claimPendingInvites,
  getAuthUser,
  getMyPartnerMemberships,
  getPartnerAccountStatus,
} from "@/lib/partner-portal";
import { formatDate, pluralizePl } from "@/lib/format";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { StatusScreen } from "@/components/status-screen";
import { signOutPartner } from "./actions";
import { PartnerAccessRevoked } from "./access-revoked";

export default async function PartnerHomePage() {
  const user = await getAuthUser();
  if (!user) redirect("/partner/login");

  // Zaproszenia na adres potwierdzony logowaniem → aktywny dostęp.
  await claimPendingInvites(user);
  const memberships = await getMyPartnerMemberships(user.id);
  if (memberships.length === 1) redirect(`/partner/${memberships[0].partner.id}`);
  if (memberships.length === 0 && (await getPartnerAccountStatus(user)) === "revoked") {
    return <PartnerAccessRevoked email={user.email} />;
  }

  if (memberships.length === 0) {
    return (
      <StatusScreen
        icon={Store}
        title="Brak dostępu do panelu partnera"
        actions={
          <>
            {/* Organizator zalogowany tym samym kontem trafia tu z /partner — droga do swojego panelu. */}
            <Button asChild variant="outline" size="lg">
              <Link href="/admin">Przejdź do panelu organizatora</Link>
            </Button>
            <form action={signOutPartner} className="flex flex-col">
              <Button variant="ghost" type="submit">Wyloguj</Button>
            </form>
          </>
        }
        note={<>Zalogowano jako {user.email}</>}
      >
        <p>
          Ten adres nie ma aktywnego dostępu do żadnego panelu partnera. Jeśli dostałeś(-aś)
          zaproszenie, mogło wygasnąć albo zostać unieważnione — poproś organizatora o nowe.
        </p>
      </StatusScreen>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-2xl items-center justify-between gap-3 px-4">
          <Logo />
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-xs text-muted-foreground max-sm:hidden">{user.email}</span>
            <form action={signOutPartner}>
              <Button variant="ghost" size="sm" type="submit">
                <LogOut className="size-4" aria-hidden="true" />
                Wyloguj
              </Button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-primary">Panel partnera</p>
          <h1 className="text-2xl font-bold tracking-tight">Wybierz panel</h1>
          <p className="text-sm text-muted-foreground">
            Masz dostęp do {memberships.length}{" "}
            {pluralizePl(memberships.length, ["panelu", "paneli", "paneli"])} partnera.
          </p>
        </div>
        <ul className="flex flex-col gap-3">
          {memberships.map((m) => (
            <li key={m.accessId}>
              <Link
                href={`/partner/${m.partner.id}`}
                className="group flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-sm transition-colors hover:border-primary/40 hover:bg-accent/40"
              >
                <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-white">
                  {m.partner.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.partner.logo_url} alt="" className="size-full object-contain p-1" />
                  ) : (
                    <Building2 className="size-6 text-muted-foreground" aria-hidden="true" />
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="truncate font-semibold">{m.partner.name}</p>
                  <p className="truncate text-sm text-muted-foreground">{m.event.name}</p>
                  {m.event.starts_at && (
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Calendar className="size-3.5" aria-hidden="true" />
                      {formatDate(m.event.starts_at, m.event.timezone)}
                    </p>
                  )}
                </div>
                <ChevronRight className="size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

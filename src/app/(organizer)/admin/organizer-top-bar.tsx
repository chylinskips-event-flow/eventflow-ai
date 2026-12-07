import Link from "next/link";
import { LogOut, UserCog } from "lucide-react";
import { signOut } from "../actions";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { isBillingEnabled } from "@/lib/entitlements";
import { getCurrentMembership } from "@/lib/organizations";

/** Górny pasek panelu organizatora poza wydarzeniem (lista wydarzeń, nowe wydarzenie). */
export async function OrganizerTopBar({ email }: { email?: string | null }) {
  // Plan, API i zespół — tylko właściciel organizacji (członkowie zespołu ich nie widzą).
  const isOwner = (await getCurrentMembership())?.role === "owner";
  return (
    <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/admin" aria-label="Twoje wydarzenia" className="shrink-0">
          <Logo variant="adaptive" />
        </Link>
        <nav aria-label="Konto" className="flex min-w-0 items-center gap-1 sm:gap-2">
          {isOwner && (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href="/admin/zespol">Zespół</Link>
              </Button>
              <Button asChild variant="ghost" size="sm" className="max-sm:hidden">
                <Link href="/admin/api">API</Link>
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href="/admin/billing">{isBillingEnabled() ? "Plan i płatności" : "Pakiety"}</Link>
              </Button>
            </>
          )}
          <Button asChild variant="ghost" size="sm">
            <Link href="/admin/konto" aria-label="Konto i bezpieczeństwo">
              <UserCog className="size-4 sm:hidden" aria-hidden="true" />
              <span className="max-sm:hidden">Konto</span>
            </Link>
          </Button>
          {email && (
            <span className="hidden max-w-56 truncate text-sm text-muted-foreground md:inline" title={email}>
              {email}
            </span>
          )}
          <form action={signOut}>
            <Button type="submit" variant="outline" size="sm">
              <LogOut className="size-4" aria-hidden="true" />
              <span className="max-sm:sr-only">Wyloguj</span>
            </Button>
          </form>
        </nav>
      </div>
    </header>
  );
}

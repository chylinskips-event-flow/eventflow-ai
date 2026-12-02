import Link from "next/link";
import { ChevronLeft, ShieldCheck } from "lucide-react";
import { requireSuperAdmin } from "@/lib/platform-admin";
import { isBillingEnabled } from "@/lib/entitlements";
import { Logo } from "@/components/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PlatformNav } from "./platform-nav";

// Layout też weryfikuje rolę, ale każda strona i akcja robi to ponownie —
// layout nie renderuje się przy każdej nawigacji klienta.
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireSuperAdmin();
  const billingEnabled = isBillingEnabled();

  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/admin/platform" aria-label="Panel operatora" className="shrink-0">
              <Logo variant="adaptive" />
            </Link>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-foreground px-2 py-0.5 text-xs font-semibold text-background">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              Operator
            </span>
            <Badge variant={billingEnabled ? "success" : "secondary"} className="max-sm:hidden">
              Billing {billingEnabled ? "włączony" : "wyłączony"}
            </Badge>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            {admin.email && (
              <span className="hidden max-w-56 truncate text-sm text-muted-foreground md:inline" title={admin.email}>
                {admin.email}
              </span>
            )}
            <Button asChild variant="outline" size="sm">
              <Link href="/admin">
                <ChevronLeft className="size-4" aria-hidden="true" />
                <span className="max-sm:sr-only">Panel organizatora</span>
              </Link>
            </Button>
          </div>
        </div>
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <PlatformNav />
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}

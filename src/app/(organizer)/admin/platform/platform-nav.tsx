"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, CalendarDays, Inbox, ScrollText } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/admin/platform", label: "Organizacje", icon: Building2, match: (p: string) => p === "/admin/platform" || p.startsWith("/admin/platform/organizations") },
  { href: "/admin/platform/events", label: "Eventy", icon: CalendarDays, match: (p: string) => p.startsWith("/admin/platform/events") },
  { href: "/admin/platform/inquiries", label: "Zapytania", icon: Inbox, match: (p: string) => p.startsWith("/admin/platform/inquiries") },
  { href: "/admin/platform/audit", label: "Audyt", icon: ScrollText, match: (p: string) => p.startsWith("/admin/platform/audit") },
];

/** Zakładki panelu operatora — aktywna podkreślona (szczegóły organizacji należą do „Organizacje”). */
export function PlatformNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Panel operatora" className="-mb-px flex gap-1 overflow-x-auto">
      {ITEMS.map(({ href, label, icon: Icon, match }) => {
        const active = match(pathname);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
              active
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

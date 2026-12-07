"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  UserCog,
  LayoutDashboard,
  Settings,
  Mic,
  CalendarDays,
  Users,
  Handshake,
  Target,
  Gift,
  Ticket,
  FileText,
  Megaphone,
  Network,
  MessageCircleQuestion,
  Presentation,
  ScanLine,
  ShoppingBag,
  UtensilsCrossed,
  DoorOpen,
  CreditCard,
  ChevronLeft,
  Images,
  LogOut,
  Menu,
  X,
  ChartColumn,
  TrendingUp,
  Layers,
  Sparkles,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Logo } from "@/components/logo";

type NavItem = { href: string; icon: LucideIcon; label: string };
export type NavSection = { id: string; label: string; items: NavItem[] };

/** Menu wydarzenia w sekcjach: Pulpit (strona główna wydarzenia) i Ustawienia na górze. */
export function buildNavSections(
  base: string,
  { gamificationEnabled, hasLottery }: { gamificationEnabled: boolean; hasLottery: boolean },
): NavSection[] {
  return [
    {
      id: "home",
      label: "Wydarzenie",
      items: [
        { href: base,               icon: LayoutDashboard, label: "Pulpit"     },
        { href: `${base}/settings`, icon: Settings,        label: "Ustawienia" },
        { href: `${base}/statystyki`, icon: TrendingUp,    label: "Statystyki" },
        { href: `${base}/raport`,   icon: ChartColumn,     label: "Raport"     },
        { href: `${base}/edycje`,   icon: Layers,          label: "Edycje"     },
        { href: `${base}/asystent`, icon: Sparkles,        label: "Asystent AI" },
      ],
    },
    {
      id: "prep",
      label: "Przygotowanie",
      items: [
        { href: `${base}/content`,  icon: FileText,     label: "Strona wydarzenia" },
        { href: `${base}/speakers`, icon: Mic,          label: "Prelegenci" },
        { href: `${base}/sessions`, icon: CalendarDays, label: "Agenda"     },
        { href: `${base}/tickets`,  icon: ShoppingBag,  label: "Bilety"     },
      ],
    },
    {
      id: "people",
      label: "Ludzie i partnerzy",
      items: [
        { href: `${base}/attendees`, icon: Users,     label: "Uczestnicy" },
        { href: `${base}/partners`,  icon: Handshake, label: "Partnerzy"  },
      ],
    },
    {
      id: "event-day",
      label: "Dzień eventu",
      items: [
        { href: `${base}/reception`,  icon: ScanLine,              label: "Recepcja"      },
        { href: `${base}/access`,     icon: DoorOpen,              label: "Wejścia"       },
        { href: `${base}/meals`,      icon: UtensilsCrossed,       label: "Posiłki"       },
        { href: `${base}/moderator`,  icon: Presentation,          label: "Prowadzący"    },
        { href: `${base}/engagement`, icon: MessageCircleQuestion, label: "Q&A i ankiety" },
        { href: `${base}/messages`,   icon: Megaphone,             label: "Komunikaty"    },
        { href: `${base}/gallery`,    icon: Images,                label: "Galeria"       },
      ],
    },
    {
      id: "engagement",
      label: "Zaangażowanie",
      items: [
        { href: `${base}/quests`, icon: Target, label: "Grywalizacja" },
        ...(gamificationEnabled
          ? [{ href: `${base}/rewards`, icon: Gift, label: "Nagrody" }]
          : []),
        ...(hasLottery
          ? [{ href: `${base}/lottery`, icon: Ticket, label: "Loteria" }]
          : []),
        { href: `${base}/mixer`, icon: Network, label: "Business Mixer" },
      ],
    },
    {
      id: "billing",
      label: "Rozliczenia",
      items: [{ href: `${base}/payments`, icon: CreditCard, label: "Płatności" }],
    },
  ];
}

export type SidebarEvent = {
  name: string;
  status: string;
  primaryColor: string | null;
  logoUrl: string | null;
};

const STATUS_DOT: Record<string, { label: string; className: string }> = {
  draft: { label: "Szkic", className: "bg-ev-sidebar-muted" },
  published: { label: "Opublikowane", className: "bg-emerald-400" },
  live: { label: "Na żywo", className: "bg-rose-400 animate-pulse" },
  completed: { label: "Zakończone", className: "bg-ev-sidebar-muted" },
  archived: { label: "Zarchiwizowane", className: "bg-ev-sidebar-muted" },
};

function eventInitials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter((w) => /\p{L}/u.test(w[0] ?? ""))
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "E"
  );
}

export function EventSidebar({
  eventId,
  gamificationEnabled,
  hasLottery,
  userEmail,
  signOut,
  event,
  receptionOnly = false,
  orgWide = true,
}: {
  eventId: string;
  gamificationEnabled: boolean;
  hasLottery: boolean;
  userEmail: string | null;
  signOut: () => Promise<void>;
  /** Karta bieżącego wydarzenia na górze menu (nazwa, kolor, logo, status). */
  event?: SidebarEvent | null;
  /** Rola recepcji w zespole: w menu tylko Recepcja. */
  receptionOnly?: boolean;
  /** Dostęp do całej organizacji (edycje, płatności); bez niego te pozycje znikają z menu. */
  orgWide?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();
  const base = `/admin/events/${eventId}`;
  const sections = receptionOnly
    ? [{ id: "event-day", label: "Dzień eventu", items: [{ href: `${base}/reception`, icon: ScanLine, label: "Recepcja" }] }]
    : buildNavSections(base, { gamificationEnabled, hasLottery })
        .map((section) => ({
          ...section,
          items: orgWide
            ? section.items
            : section.items.filter((item) => item.href !== `${base}/edycje` && item.href !== `${base}/payments`),
        }))
        .filter((section) => section.items.length > 0);

  function isActive(href: string): boolean {
    if (href === base) return pathname === base;
    return pathname.startsWith(href);
  }

  // Sekcja z aktywną pozycją zawsze widoczna — przewijamy menu do aktywnej pozycji
  // (po wejściu na stronę i po otwarciu menu na telefonie).
  const activeRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  useEffect(() => {
    const key = isOpen ? "mobile" : "desktop";
    activeRefs.current[key]?.scrollIntoView({ block: "nearest" });
  }, [isOpen, pathname]);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  const sidebarContent = (variant: "desktop" | "mobile") => (
    <div className="flex h-full flex-col overflow-hidden bg-ev-sidebar">
      {/* Logo */}
      <div className="flex h-14 shrink-0 items-center px-5">
        <Logo variant="onDark" />
      </div>

      {event && (
        <div
          data-tour={variant === "desktop" ? "event-card" : undefined}
          className="mx-3 mb-1 flex shrink-0 items-center gap-3 rounded-xl border border-ev-sidebar-border bg-ev-sidebar-hover/60 p-2.5"
        >
          <span
            className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ev-sidebar-active text-xs font-bold text-white"
            style={event.primaryColor ? { backgroundColor: event.primaryColor } : undefined}
            aria-hidden="true"
          >
            {event.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={event.logoUrl} alt="" className="size-full bg-white object-contain p-0.5" />
            ) : (
              eventInitials(event.name)
            )}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold text-ev-sidebar-fg" title={event.name}>
              {event.name}
            </span>
            <span className="flex items-center gap-1.5 text-xs text-ev-sidebar-muted">
              <span className={`size-1.5 rounded-full ${(STATUS_DOT[event.status] ?? STATUS_DOT.draft).className}`} aria-hidden="true" />
              {(STATUS_DOT[event.status] ?? STATUS_DOT.draft).label}
            </span>
          </span>
        </div>
      )}

      {/* Nav — sekcje z etykietami jako nagłówki, przewijane */}
      <nav aria-label="Menu wydarzenia" className="flex-1 overflow-y-auto px-3 py-3">
        {sections.map((section) => {
          const headingId = `nav-${variant}-${section.id}`;
          return (
            <div key={section.id} className="mb-3 last:mb-0">
              <h2
                id={headingId}
                className="px-3 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-ev-sidebar-muted/80"
              >
                {section.label}
              </h2>
              <ul aria-labelledby={headingId} className="flex flex-col gap-0.5">
                {section.items.map((item) => {
                  const active = isActive(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        ref={active ? (el) => { activeRefs.current[variant] = el; } : undefined}
                        data-tour={variant === "desktop" ? `nav:${item.href.slice(base.length) || "/"}` : undefined}
                        aria-current={active ? "page" : undefined}
                        onClick={() => setIsOpen(false)}
                        className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ev-sidebar-active-fg md:py-1.5 ${
                          active
                            ? "bg-ev-sidebar-active text-ev-sidebar-active-fg shadow-sm shadow-black/20"
                            : "text-ev-sidebar-fg/85 hover:bg-ev-sidebar-hover hover:text-ev-sidebar-fg"
                        }`}
                      >
                        <item.icon
                          className={`size-4 shrink-0 transition-colors ${
                            active ? "" : "text-ev-sidebar-muted group-hover:text-ev-sidebar-fg"
                          }`}
                          aria-hidden="true"
                        />
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Footer — pinned to bottom */}
      <div className="shrink-0 border-t border-ev-sidebar-border px-3 py-3">
        <Link
          href="/admin"
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ev-sidebar-muted transition-colors hover:bg-ev-sidebar-hover hover:text-ev-sidebar-fg"
        >
          <ChevronLeft className="size-4 shrink-0" />
          Wszystkie wydarzenia
        </Link>
        <Link
          href="/admin/konto"
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ev-sidebar-muted transition-colors hover:bg-ev-sidebar-hover hover:text-ev-sidebar-fg"
        >
          <UserCog className="size-4 shrink-0" aria-hidden="true" />
          Konto i bezpieczeństwo
        </Link>
        <div className="mt-2 flex items-center gap-2.5 rounded-lg px-2.5 py-1.5">
          <span
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ev-sidebar-hover text-xs font-semibold uppercase text-ev-sidebar-fg"
            aria-hidden="true"
          >
            {userEmail?.[0] ?? "?"}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs text-ev-sidebar-muted" title={userEmail ?? undefined}>
            {userEmail ?? "Organizator"}
          </span>
          <form action={signOut}>
            <button
              type="submit"
              title="Wyloguj"
              className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-ev-sidebar-muted transition-colors hover:bg-ev-sidebar-hover hover:text-ev-sidebar-fg"
            >
              <LogOut className="size-4" aria-hidden="true" />
              <span className="sr-only">Wyloguj</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar — fixed */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col md:flex">
        {sidebarContent("desktop")}
      </aside>

      {/* Mobile: hamburger button (wyśrodkowany w nagłówku h-14) */}
      <button
        onClick={() => setIsOpen(true)}
        className="fixed left-4 top-2.5 z-40 flex size-9 items-center justify-center rounded-lg border bg-background shadow-sm md:hidden"
        aria-label="Otwórz menu"
        aria-expanded={isOpen}
      >
        <Menu className="size-5" />
      </button>

      {/* Mobile: overlay + drawer */}
      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/50 md:hidden"
            onClick={() => setIsOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Menu wydarzenia"
            className="fixed inset-y-0 left-0 z-50 w-64 md:hidden"
          >
            {sidebarContent("mobile")}
            <button
              onClick={() => setIsOpen(false)}
              className="absolute right-3 top-4 flex size-8 items-center justify-center rounded-lg text-ev-sidebar-muted hover:bg-ev-sidebar-hover hover:text-ev-sidebar-fg"
              aria-label="Zamknij menu"
            >
              <X className="size-4" />
            </button>
          </aside>
        </>
      )}
    </>
  );
}

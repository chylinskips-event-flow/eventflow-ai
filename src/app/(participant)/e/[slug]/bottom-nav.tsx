"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  CalendarDays,
  Users,
  Target,
  MoreHorizontal,
  X,
  Handshake,
  MicVocal,
  Network,
  Trophy,
  Gift,
  Images,
  User,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = { href: string; icon: LucideIcon; label: string };

export function BottomNav({
  slug,
  gamificationEnabled,
  hasMixer = false,
  hasGallery = false,
  basePath,
}: {
  slug: string;
  gamificationEnabled: boolean;
  hasMixer?: boolean;
  /** Galeria opublikowana, a uczestnik ma check-in. */
  hasGallery?: boolean;
  basePath: string;
}) {
  const pathname = usePathname();
  const homeHref = basePath || "/";
  // Arkusz „Więcej” zamyka się po zmianie strony: zapamiętana ścieżka, przy której go otwarto.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const moreOpen = openedAt === pathname;
  const setMoreOpen = (open: boolean | ((prev: boolean) => boolean)) =>
    setOpenedAt((prev) => {
      const wasOpen = prev === pathname;
      const next = typeof open === "function" ? open(wasOpen) : open;
      return next ? pathname : null;
    });

  const mainItems: NavItem[] = [
    { href: homeHref,                      icon: Home,         label: "Start"       },
    { href: `${basePath}/agenda`,          icon: CalendarDays, label: "Agenda"      },
    { href: `${basePath}/attendees`,       icon: Users,        label: "Uczestnicy"  },
  ];
  if (gamificationEnabled) {
    mainItems.push({ href: `${basePath}/quests`, icon: Target, label: "Questy" });
  }

  const sheetItems: NavItem[] = [
    { href: `${basePath}/contacts`,  icon: Handshake, label: "Kontakty"    },
    { href: `${basePath}/speakers`,  icon: MicVocal,  label: "Prelegenci"  },
    ...(gamificationEnabled
      ? [
          { href: `${basePath}/ranking`, icon: Trophy, label: "Ranking" },
          { href: `${basePath}/rewards`, icon: Gift,   label: "Nagrody" },
        ]
      : []),
    ...(hasMixer
      ? [{ href: `${basePath}/mixer`, icon: Network, label: "Mixer" } as NavItem]
      : []),
    ...(hasGallery
      ? [{ href: `${basePath}/zdjecia`, icon: Images, label: "Zdjęcia" } as NavItem]
      : []),
    { href: `${basePath}/profile`,   icon: User,      label: "Profil"      },
  ];

  // Dawny adres /e/{slug}/… przy krótkich linkach /{slug}/… — porównujemy bez „/e”.
  const legacyPrefix = basePath ? `/e${basePath}` : null;
  const currentPath =
    legacyPrefix && (pathname === legacyPrefix || pathname.startsWith(`${legacyPrefix}/`)) ? pathname.slice(2) : pathname;

  function isMainActive(href: string) {
    return href === homeHref ? currentPath === href : currentPath.startsWith(href);
  }

  const isMoreActive = !moreOpen && sheetItems.some((i) => currentPath.startsWith(i.href));

  return (
    <>
      {/* Overlay */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          aria-hidden
          onClick={() => setMoreOpen(false)}
        />
      )}

      {/* Sheet „Więcej" — montowany tylko gdy open */}
      {moreOpen && (
        <div className="fixed bottom-16 left-0 right-0 z-50 rounded-t-2xl border-t bg-card shadow-xl md:hidden">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <span className="text-sm font-semibold">Więcej</span>
            <button
              onClick={() => setMoreOpen(false)}
              className="rounded-full p-1 text-muted-foreground hover:bg-muted"
              aria-label="Zamknij"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 p-2">
            {sheetItems.map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-xl p-3 text-[11px] font-medium transition-colors",
                    active
                      ? "text-primary"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <item.icon
                    className={cn("size-6", active ? "text-primary" : "text-muted-foreground")}
                  />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Nav bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t bg-card md:hidden">
        <div className="flex items-stretch">
          {mainItems.map((item) => {
            const active = isMainActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <item.icon className={cn("size-5", active && "text-primary")} />
                {item.label}
              </Link>
            );
          })}

          <button
            onClick={() => setMoreOpen((o) => !o)}
            className={cn(
              "flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition-colors",
              isMoreActive || moreOpen
                ? "text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <MoreHorizontal
              className={cn("size-5", (isMoreActive || moreOpen) && "text-primary")}
            />
            Więcej
          </button>
        </div>
      </nav>
    </>
  );
}

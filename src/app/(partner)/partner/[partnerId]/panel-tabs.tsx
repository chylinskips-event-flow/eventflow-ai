"use client";

import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  FileText,
  MessageSquare,
  Store,
  Ticket,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import {
  TAB_STATUS_MARK,
  type NextTask,
  type TabInfo,
  type TabKey,
} from "@/lib/partner-panel-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { TabBar as SharedTabBar, panelDomId, tabDomId } from "@/components/tab-bar";

export const tabId = (key: TabKey) => tabDomId("partner", key);
export const panelId = (key: TabKey) => panelDomId("partner", key);

const MARK_CLASS = {
  done: "text-green-600 dark:text-green-400",
  todo: "text-amber-600 dark:text-amber-400",
  waiting: "",
} as const;

/** Pasek zakładek panelu partnera — wspólny TabBar ze znacznikami ✓ / ● / ⏳. */
export function TabBar({
  tabs,
  active,
  onSelect,
  boothDeadline,
}: {
  tabs: TabInfo[];
  active: TabKey;
  onSelect: (key: TabKey) => void;
  boothDeadline: string | null;
}) {
  return (
    <SharedTabBar
      idPrefix="partner"
      ariaLabel="Sekcje panelu partnera"
      active={active}
      onSelect={onSelect}
      tabs={tabs.map((t) => ({
        key: t.key,
        label: t.label,
        title: t.key === "stoisko" && boothDeadline ? "Termin składania: " + boothDeadline : undefined,
        mark: t.status
          ? { symbol: TAB_STATUS_MARK[t.status].mark, label: TAB_STATUS_MARK[t.status].label, className: MARK_CLASS[t.status] }
          : null,
      }))}
    />
  );
}

/** „Uzupełnione X z Y” — bez procentów i animacji. */
export function ProgressLine({ done, total }: { done: number; total: number }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="shrink-0 text-muted-foreground">
        Uzupełnione {done} z {total}
      </span>
      <div className="flex flex-1 gap-1" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={cn("h-1.5 flex-1 rounded-full", i < done ? "bg-primary" : "bg-muted")} />
        ))}
      </div>
    </div>
  );
}

const TAB_ICONS: Partial<Record<TabKey, LucideIcon>> = {
  wizytowka: Building2,
  materialy: FileText,
  stoisko: Store,
  leady: MessageSquare,
  bilety: Ticket,
  kontakt: UserRound,
};

const STATUS_PILL = {
  done: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
  todo: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  waiting: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300",
} as const;

/** Ekran „Co dalej?”: 1–2 najważniejsze zadania i przegląd sekcji panelu ze stanem. */
export function NextSteps({
  tasks,
  tabs,
  hasWaiting,
  onOpen,
}: {
  tasks: NextTask[];
  tabs: TabInfo[];
  hasWaiting: boolean;
  onOpen: (key: TabKey) => void;
}) {
  const sections = tabs.filter((t) => t.key !== "przeglad");
  return (
    <div className="flex flex-col gap-6">
      {tasks.length === 0 ? (
        <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm dark:border-emerald-900 dark:bg-emerald-950/30">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
            <CheckCircle2 className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="font-medium">Wszystko uzupełnione</p>
            <p className="text-muted-foreground">
              {hasWaiting
                ? "Część zmian czeka jeszcze na akceptację organizatora. Damy znać e-mailem."
                : "Możesz wrócić tu w każdej chwili, żeby coś poprawić."}
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">Do zrobienia teraz</h2>
          {tasks.map((t) => {
            const Icon = TAB_ICONS[t.tab] ?? ArrowRight;
            return (
              <Card key={`${t.tab}-${t.title}`} className="border-primary/30">
                <CardContent className="flex flex-wrap items-center gap-3 py-4">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{t.title}</p>
                    <p className="text-sm text-muted-foreground">{t.description}</p>
                  </div>
                  <Button size="sm" onClick={() => onOpen(t.tab)} className="max-sm:w-full">
                    Przejdź <ArrowRight />
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {sections.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">Sekcje panelu</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {sections.map((t) => {
              const Icon = TAB_ICONS[t.key] ?? ArrowRight;
              return (
                <li key={t.key}>
                  <button
                    type="button"
                    onClick={() => onOpen(t.key)}
                    className="group flex w-full items-center gap-3 rounded-2xl border bg-card p-4 text-left shadow-sm transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground group-hover:text-primary">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                      <span className="font-medium">{t.label}</span>
                      {t.status && (
                        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_PILL[t.status])}>
                          {TAB_STATUS_MARK[t.status].label.charAt(0).toUpperCase() + TAB_STATUS_MARK[t.status].label.slice(1)}
                        </span>
                      )}
                    </span>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

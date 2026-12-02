"use client";

import { useState, useTransition } from "react";
import { UserCheck, UserX, Clock, Plus, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyList } from "@/components/admin-section";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  addParticipants,
  setParticipantStatus,
  dropParticipant,
  undropParticipant,
} from "../actions";
import type { MixerParticipant } from "@/lib/mixer/getters";

type AttendeeOption = { id: string; name: string; company: string | null };

type Props = {
  eventId: string;
  mixerId: string;
  participants: MixerParticipant[];
  allAttendees: AttendeeOption[];
  existingAttendeeIds: string[];
  isLive?: boolean;
  mixerStatus?: string;
};

const STATUS_CONFIG = {
  active:  { label: "Aktywny",     pill: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300", dot: "bg-emerald-500" },
  absent:  { label: "Nieobecny",   pill: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300", dot: "bg-amber-500" },
  dropped: { label: "Zrezygnował", pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" },
};

function initialsOf(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "?"
  );
}

export function ParticipantsPanel({
  eventId,
  mixerId,
  participants,
  allAttendees,
  existingAttendeeIds,
  isLive = false,
  mixerStatus,
}: Props) {
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, start] = useTransition();
  const [statusPending, setStatusPending] = useState<string | null>(null);
  const [dropConfirmId, setDropConfirmId] = useState<string | null>(null);

  // Dozwolone w 'running' i 'generated' — używa dedykowanych akcji drop/undrop
  const canDrop = mixerStatus === "running" || mixerStatus === "generated";

  const activeCount = participants.filter((p) => p.status === "active").length;

  const available = allAttendees.filter(
    (a) => !existingAttendeeIds.includes(a.id),
  );
  const filteredAvailable = available.filter(
    (a) =>
      a.name.toLowerCase().includes(search.toLowerCase()) ||
      (a.company ?? "").toLowerCase().includes(search.toLowerCase()),
  );

  const filtered = participants.filter(
    (p) =>
      p.display_name.toLowerCase().includes(search.toLowerCase()) ||
      (p.company ?? "").toLowerCase().includes(search.toLowerCase()),
  );

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleAdd() {
    if (selectedIds.size === 0) return;
    start(async () => {
      await addParticipants(mixerId, eventId, [...selectedIds]);
      setSelectedIds(new Set());
      setIsOpen(false);
    });
  }

  function handleStatus(
    participantId: string,
    status: "active" | "absent" | "dropped",
  ) {
    setStatusPending(participantId);
    start(async () => {
      await setParticipantStatus(participantId, mixerId, eventId, status);
      setStatusPending(null);
    });
  }

  function handleDrop(participantId: string) {
    setStatusPending(participantId);
    setDropConfirmId(null);
    start(async () => {
      await dropParticipant(eventId, mixerId, participantId);
      setStatusPending(null);
    });
  }

  function handleUndrop(participantId: string) {
    setStatusPending(participantId);
    start(async () => {
      await undropParticipant(eventId, mixerId, participantId);
      setStatusPending(null);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
            {activeCount} aktywnych
          </span>
          <span className="rounded-full bg-muted px-2.5 py-1 font-medium text-muted-foreground">
            {participants.length} łącznie
          </span>
        </p>
        <Dialog open={isOpen} onOpenChange={setIsOpen}>
          <DialogTrigger asChild>
            <Button size="sm" disabled={isLive}>
              <Plus className="size-4" aria-hidden="true" />
              Dodaj z listy
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Dodaj uczestników</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Szukaj..."
                  className="pl-9"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div className="max-h-64 overflow-y-auto rounded-lg border">
                {filteredAvailable.length === 0 ? (
                  <p className="p-4 text-center text-sm text-muted-foreground">
                    Brak uczestników do dodania.
                  </p>
                ) : (
                  filteredAvailable.map((a) => (
                    <label
                      key={a.id}
                      className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-accent"
                    >
                      <input
                        type="checkbox"
                        checked={selectedIds.has(a.id)}
                        onChange={() => toggleSelect(a.id)}
                        className="size-4 rounded border-border"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{a.name}</p>
                        {a.company && (
                          <p className="truncate text-xs text-muted-foreground">{a.company}</p>
                        )}
                      </div>
                    </label>
                  ))
                )}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  {selectedIds.size > 0 ? `${selectedIds.size} zaznaczonych` : ""}
                </span>
                <Button
                  onClick={handleAdd}
                  disabled={selectedIds.size === 0 || isPending}
                  size="sm"
                >
                  {isPending ? "Dodawanie..." : `Dodaj${selectedIds.size > 0 ? ` (${selectedIds.size})` : ""}`}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Participant list search */}
      {participants.length > 0 && (
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Szukaj uczestnika..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      )}

      {participants.length === 0 ? (
        <EmptyList
          icon={Users}
          title="Brak uczestników — dodaj ich z listy zarejestrowanych."
          text="Do mixera trafiają zatwierdzeni uczestnicy wydarzenia. Potrzeba co najmniej 2 aktywnych osób, by wygenerować plan."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40">
              <tr className="text-xs">
                <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">Uczestnik</th>
                <th className="hidden px-4 py-2.5 text-left font-medium text-muted-foreground sm:table-cell">Firma</th>
                <th className="px-2 py-2.5 text-left font-medium text-muted-foreground sm:px-4">Status</th>
                <th className="px-4 py-2.5 text-right font-medium text-muted-foreground"><span className="sr-only">Akcje</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((p) => {
                const cfg = STATUS_CONFIG[p.status as keyof typeof STATUS_CONFIG] ?? STATUS_CONFIG.active;
                const loading = statusPending === p.id;
                const isDropped = p.status === "dropped";
                return (
                  <tr key={p.id} className={isDropped ? "text-muted-foreground" : "hover:bg-muted/30"}>
                    <td className="px-4 py-2">
                      <span className="flex items-center gap-2.5">
                        <span
                          className={cn(
                            "flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                            isDropped ? "bg-muted" : "bg-primary/10 text-primary",
                          )}
                          aria-hidden="true"
                        >
                          {initialsOf(p.display_name)}
                        </span>
                        <span className={cn("font-medium", isDropped && "line-through")}>{p.display_name}</span>
                      </span>
                    </td>
                    <td className="hidden px-4 py-2 text-muted-foreground sm:table-cell">
                      {p.company ?? "—"}
                    </td>
                    <td className="px-2 py-2 sm:px-4">
                      <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", cfg.pill)}>
                        <span className={cn("size-1.5 rounded-full", cfg.dot)} aria-hidden="true" />
                        {cfg.label}
                      </span>
                    </td>
                    <td className="px-2 py-2 sm:px-4">
                      <div className="flex justify-end gap-1">
                        {/* Istniejące przyciski statusu (ukryte gdy canDrop i uczestnik dropped,
                            lub gdy stary drop zastąpiony nowym AlertDialog) */}
                        {p.status !== "active" && !(canDrop && isDropped) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={loading || isLive}
                            onClick={() => handleStatus(p.id, "active")}
                            title={isLive ? "Zablokowane w trakcie biegu" : "Oznacz jako aktywny"}
                            aria-label={`Oznacz jako aktywny: ${p.display_name}`}
                          >
                            <UserCheck className="size-3.5" />
                          </Button>
                        )}
                        {p.status !== "absent" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={loading || isLive}
                            onClick={() => handleStatus(p.id, "absent")}
                            title={isLive ? "Zablokowane w trakcie biegu" : "Oznacz jako nieobecny"}
                            aria-label={`Oznacz jako nieobecny: ${p.display_name}`}
                          >
                            <Clock className="size-3.5" />
                          </Button>
                        )}
                        {/* Stary przycisk drop — ukryty gdy canDrop (zastąpiony AlertDialog) */}
                        {p.status !== "dropped" && !canDrop && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={loading || isLive}
                            onClick={() => handleStatus(p.id, "dropped")}
                            className="text-destructive hover:text-destructive"
                            title={isLive ? "Zablokowane w trakcie biegu" : "Usuń z mixera"}
                            aria-label={`Usuń z mixera: ${p.display_name}`}
                          >
                            <UserX className="size-3.5" />
                          </Button>
                        )}

                        {/* Nowy przycisk „Zrezygnował" z potwierdzeniem — gdy canDrop i nie dropped */}
                        {canDrop && !isDropped && (
                          <AlertDialog
                            open={dropConfirmId === p.id}
                            onOpenChange={(o) => { if (!o) setDropConfirmId(null); }}
                          >
                            <AlertDialogTrigger asChild>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={loading}
                                onClick={() => setDropConfirmId(p.id)}
                                className="text-destructive hover:text-destructive"
                                title="Oznacz jako zrezygnowany"
                                aria-label={`Oznacz jako zrezygnowany: ${p.display_name}`}
                              >
                                <UserX className="size-3.5" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Oznaczyć jako zrezygnowany?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  {p.display_name} zostanie oznaczony jako zrezygnowany. Nie pojawi się w przeliczonych rundach.
                                  Możesz przywrócić go przyciskiem „Przywróć”.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel disabled={loading}>Anuluj</AlertDialogCancel>
                                <Button
                                  variant="destructive"
                                  onClick={() => handleDrop(p.id)}
                                  disabled={loading}
                                >
                                  {loading ? "..." : "Zrezygnował"}
                                </Button>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        )}

                        {/* Nowy przycisk „Przywróć" — gdy canDrop i dropped */}
                        {canDrop && isDropped && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={loading}
                            onClick={() => handleUndrop(p.id)}
                            title="Przywróć uczestnika"
                            aria-label={`Przywróć uczestnika: ${p.display_name}`}
                          >
                            <UserCheck className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

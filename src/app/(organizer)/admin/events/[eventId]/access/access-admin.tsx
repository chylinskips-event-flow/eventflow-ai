"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { DoorOpen, Download, Pencil, QrCode, Trash2, Users } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { StaffLinkStrip } from "@/components/staff-link-strip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ACCESS_LEVEL_CAPACITY_MAX,
  ACCESS_LEVEL_NAME_MAX,
  capacityLabel,
  type AccessLevelSummary,
} from "@/lib/access-levels-shared";
import {
  addAccessLevel,
  disableAccessLink,
  removeAccessLevel,
  renewAccessLink,
  updateAccessLevel,
} from "./actions";

export function AccessLevelsAdmin({
  eventId,
  levels,
  staffBaseUrl,
}: {
  eventId: string;
  levels: AccessLevelSummary[];
  staffBaseUrl: string;
}) {
  const [name, setName] = useState("");
  const [capacity, setCapacity] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await addAccessLevel(eventId, name, capacity);
      if (result.ok) {
        setName("");
        setCapacity("");
      } else setError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
        <form onSubmit={handleAdd} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-1.5">
            <Label htmlFor="access-name">Nazwa wejścia</Label>
            <Input
              id="access-name"
              placeholder="Np. Bankiet"
              value={name}
              maxLength={ACCESS_LEVEL_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:w-40">
            <Label htmlFor="access-capacity">Limit miejsc</Label>
            <Input
              id="access-capacity"
              inputMode="numeric"
              type="number"
              min={1}
              max={ACCESS_LEVEL_CAPACITY_MAX}
              placeholder="Bez limitu"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              aria-describedby="access-capacity-hint"
            />
          </div>
          <Button type="submit" disabled={pending || !name.trim()} className="shrink-0">
            Dodaj wejście
          </Button>
        </form>
        <p id="access-capacity-hint" className="text-xs text-muted-foreground">
          Puste pole limitu oznacza otwartą listę bez ograniczenia liczby osób.
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>

      {levels.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <DoorOpen className="size-6" aria-hidden="true" />
          </span>
          <p className="text-sm font-medium">Nie ma jeszcze dodatkowych wejść.</p>
          <p className="max-w-sm text-xs text-muted-foreground">
            Np. bankiet, strefa VIP albo warsztaty z limitem miejsc. Wybierasz, kto ma dostęp, a obsługa wpuszcza po
            tym samym kodzie QR co na wejściu głównym.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {levels.map((level) => (
            <li key={level.id}>
              <AccessLevelCard eventId={eventId} level={level} staffBaseUrl={staffBaseUrl} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AccessLevelCard({
  eventId,
  level,
  staffBaseUrl,
}: {
  eventId: string;
  level: AccessLevelSummary;
  staffBaseUrl: string;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(level.name);
  const [capacity, setCapacity] = useState(level.capacity === null ? "" : String(level.capacity));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const base = `/admin/events/${eventId}/access/${level.id}`;
  const staffUrl = level.access_token ? `${staffBaseUrl}/${level.access_token}` : null;
  const full = level.capacity !== null && level.granted >= level.capacity;

  function handleDelete() {
    if (!confirm(`Usunąć wejście „${level.name}”? Lista osób z dostępem też zostanie usunięta.`)) return;
    setError(null);
    startTransition(async () => {
      const result = await removeAccessLevel(eventId, level.id);
      if (!result.ok) setError(result.error);
    });
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateAccessLevel(eventId, level.id, name, capacity);
      if (result.ok) setEditing(false);
      else setError(result.error);
    });
  }

  const fillPct =
    level.capacity !== null && level.capacity > 0 ? Math.min(100, Math.round((level.granted / level.capacity) * 100)) : null;

  return (
    <div data-slot="card" className="overflow-hidden rounded-2xl border bg-card shadow-xs">
      <div className="flex flex-col gap-3 p-4 sm:p-5">
        {editing ? (
          <form onSubmit={handleSave} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor={`name-${level.id}`}>Nazwa</Label>
              <Input
                id={`name-${level.id}`}
                value={name}
                maxLength={ACCESS_LEVEL_NAME_MAX}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5 sm:w-40">
              <Label htmlFor={`cap-${level.id}`}>Limit miejsc</Label>
              <Input
                id={`cap-${level.id}`}
                type="number"
                inputMode="numeric"
                min={1}
                max={ACCESS_LEVEL_CAPACITY_MAX}
                placeholder="Bez limitu"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" disabled={pending || !name.trim()}>
                Zapisz
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEditing(false);
                  setName(level.name);
                  setCapacity(level.capacity === null ? "" : String(level.capacity));
                  setError(null);
                }}
              >
                Anuluj
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex items-start gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <DoorOpen className="size-5" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 break-words font-semibold">{level.name}</p>
                {full && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                    komplet
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                Dostęp: <span className="font-medium text-foreground">{capacityLabel(level.granted, level.capacity)}</span>
                {" · "}Weszło: <span className="font-medium text-foreground tabular-nums">{level.checkedIn}</span>
              </p>
              {fillPct !== null && (
                <div className="mt-1 h-1.5 max-w-xs overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <div
                    className={`h-full rounded-full ${full ? "bg-amber-500" : "bg-primary"}`}
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center">
              <Button
                size="icon"
                variant="ghost"
                disabled={pending}
                onClick={() => setEditing(true)}
                aria-label={`Edytuj wejście: ${level.name}`}
                title="Edytuj"
                className="text-muted-foreground"
              >
                <Pencil className="size-4" />
              </Button>
              {level.checkedIn === 0 && (
                <Button
                  size="icon"
                  variant="ghost"
                  disabled={pending}
                  onClick={handleDelete}
                  aria-label={`Usuń wejście: ${level.name}`}
                  title="Usuń"
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Link href={base} className={buttonVariants({ className: "max-sm:flex-1" })}>
            <Users className="size-4" />
            Lista dostępu
          </Link>
          <Link href={`${base}/skanuj`} className={buttonVariants({ variant: "outline", className: "max-sm:flex-1" })}>
            <QrCode className="size-4" />
            Wpuszczaj
          </Link>
          <a href={`${base}/lista.csv`} className={buttonVariants({ variant: "ghost", className: "max-sm:w-full" })}>
            <Download className="size-4" />
            Lista CSV
          </a>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <StaffLinkStrip
        staffUrl={staffUrl}
        pending={pending}
        onRenew={() => startTransition(() => renewAccessLink(eventId, level.id))}
        onDisable={() => startTransition(() => disableAccessLink(eventId, level.id))}
      />
    </div>
  );
}

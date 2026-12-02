"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  Download,
  Link2,
  Pencil,
  QrCode,
  RefreshCw,
  ShieldOff,
  Trash2,
  Users,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
      <form onSubmit={handleAdd} className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-end">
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
      <p id="access-capacity-hint" className="-mt-2 text-xs text-muted-foreground">
        Puste pole limitu oznacza otwartą listę bez ograniczenia liczby osób.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {levels.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nie ma jeszcze dodatkowych wejść.</p>
      ) : (
        levels.map((level) => (
          <AccessLevelCard key={level.id} eventId={eventId} level={level} staffBaseUrl={staffBaseUrl} />
        ))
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
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(level.name);
  const [capacity, setCapacity] = useState(level.capacity === null ? "" : String(level.capacity));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const base = `/admin/events/${eventId}/access/${level.id}`;
  const staffUrl = level.access_token ? `${staffBaseUrl}/${level.access_token}` : null;
  const full = level.capacity !== null && level.granted >= level.capacity;

  async function handleCopy() {
    if (!staffUrl) return;
    try {
      await navigator.clipboard.writeText(staffUrl);
    } catch {
      /* ignore */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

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

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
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
              <Button type="submit" size="sm" disabled={pending || !name.trim()}>
                Zapisz
              </Button>
              <Button
                type="button"
                size="sm"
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
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="min-w-0 break-words font-medium">{level.name}</p>
            <p className="text-sm text-muted-foreground">
              Dostęp: {capacityLabel(level.granted, level.capacity)}
              {full && <span className="ml-1 font-medium text-foreground">· komplet</span>} · Weszło:{" "}
              {level.checkedIn}
            </p>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Link href={base} className={buttonVariants({ size: "sm" })}>
            <Users className="mr-1.5 size-4" />
            Lista dostępu
          </Link>
          <Link href={`${base}/skanuj`} className={buttonVariants({ size: "sm", variant: "outline" })}>
            <QrCode className="mr-1.5 size-4" />
            Wpuszczaj
          </Link>
          <a href={`${base}/lista.csv`} className={buttonVariants({ size: "sm", variant: "outline" })}>
            <Download className="mr-1.5 size-4" />
            Lista CSV
          </a>
          {staffUrl ? (
            <>
              <Button size="sm" variant="outline" onClick={handleCopy}>
                {copied ? <Check className="mr-1.5 size-4" /> : <Copy className="mr-1.5 size-4" />}
                {copied ? "Skopiowano" : "Kopiuj link obsługi"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => startTransition(() => renewAccessLink(eventId, level.id))}
              >
                <RefreshCw className="mr-1.5 size-4" />
                Nowy link
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => startTransition(() => disableAccessLink(eventId, level.id))}
              >
                <ShieldOff className="mr-1.5 size-4" />
                Wyłącz link
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => startTransition(() => renewAccessLink(eventId, level.id))}
            >
              <Link2 className="mr-1.5 size-4" />
              Utwórz link obsługi
            </Button>
          )}
          {!editing && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(true)}>
              <Pencil className="mr-1.5 size-4" />
              Edytuj
            </Button>
          )}
          {level.checkedIn === 0 && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={handleDelete} className="text-destructive">
              <Trash2 className="mr-1.5 size-4" />
              Usuń
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

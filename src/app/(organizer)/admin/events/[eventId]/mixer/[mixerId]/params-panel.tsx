"use client";

import { useActionState, useState, useId } from "react";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormCard } from "@/components/admin-section";
import { updateParams, type MixerFormState } from "../actions";
import type { MixerRow } from "@/lib/mixer/getters";

type Props = {
  eventId: string;
  mixer: MixerRow;
  activeCount: number;
  isLive?: boolean;
};

function computeFeasibility(
  n: number,
  tableCount: number,
  seatMin: number,
  seatMax: number,
): { ok: boolean; label: string; tables?: number[] } {
  if (n < 2) return { ok: false, label: "Potrzeba co najmniej 2 aktywnych uczestników." };
  if (tableCount < 1 || seatMin < 2 || seatMax < seatMin)
    return { ok: false, label: "Sprawdź wartości parametrów." };
  if (n > tableCount * seatMax)
    return {
      ok: false,
      label: `Za mało stolików: ${n} os. > ${tableCount}×${seatMax}. Dodaj stoliki lub zwiększ max.`,
    };
  let t = tableCount;
  while (t > 0 && !(t * seatMin <= n && n <= t * seatMax)) t--;
  if (t === 0)
    return { ok: false, label: "Niewykonalne — zmień min/max osób przy stole." };
  const base = Math.floor(n / t);
  const rem = n - base * t;
  const sizes =
    rem > 0
      ? `${rem}×${base + 1} + ${t - rem}×${base}`
      : `${t}×${base}`;
  const tables = Array.from({ length: t }, (_, i) => (i < rem ? base + 1 : base));
  return { ok: true, label: `OK — ${sizes} os./stół (${t} stoliki aktywne)`, tables };
}

const IDLE: MixerFormState = { status: "idle" };

export function ParamsPanel({ eventId, mixer, activeCount, isLive = false }: Props) {
  const id = useId();
  const [tableCount, setTableCount] = useState(String(mixer.table_count));
  const [seatMin, setSeatMin] = useState(String(mixer.seat_min));
  const [seatMax, setSeatMax] = useState(String(mixer.seat_max));

  const feasibility = computeFeasibility(
    activeCount,
    parseInt(tableCount) || 0,
    parseInt(seatMin) || 0,
    parseInt(seatMax) || 0,
  );

  const [state, action, isPending] = useActionState(
    updateParams.bind(null, mixer.id, eventId),
    IDLE,
  );

  return (
    <form action={action} className="flex flex-col gap-4" aria-disabled={isLive}>
      {/* Feasibility hint */}
      <div
        className={`flex flex-col gap-3 rounded-2xl border p-4 text-sm ${
          feasibility.ok
            ? "border-green-200 bg-green-50 text-green-800 dark:border-green-800/40 dark:bg-green-950/30 dark:text-green-300"
            : "border-yellow-200 bg-yellow-50 text-yellow-800 dark:border-yellow-800/40 dark:bg-yellow-950/30 dark:text-yellow-300"
        }`}
      >
        <div className="flex items-start gap-2">
          {feasibility.ok ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            <span className="font-medium">{activeCount} aktywnych uczestników — </span>
            {feasibility.label}
          </span>
        </div>
        {feasibility.tables && feasibility.tables.length <= 40 && (
          <ul className="flex flex-wrap gap-1.5 pl-6" aria-label="Podgląd stolików">
            {feasibility.tables.map((size, i) => (
              <li
                key={i}
                title={`Stół ${i + 1}: ${size} os.`}
                className="flex size-9 flex-col items-center justify-center rounded-full border border-green-300 bg-white text-[10px] leading-none font-semibold tabular-nums text-green-800 dark:border-green-800 dark:bg-green-950/50 dark:text-green-200"
              >
                {size}
                <span className="font-normal opacity-70">os.</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <FormCard title="Stoliki">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-tc`}>Liczba stolików</Label>
            <Input
              id={`${id}-tc`}
              aria-describedby={`${id}-tc-hint`}
              name="table_count"
              type="number"
              min={1}
              value={tableCount}
              onChange={(e) => setTableCount(e.target.value)}
              disabled={isLive}
            />
            <p id={`${id}-tc-hint`} className="text-xs text-muted-foreground">Ile stolików ustawiacie na sali.</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-sm`}>Najmniej osób przy stole</Label>
            <Input
              id={`${id}-sm`}
              aria-describedby={`${id}-sm-hint`}
              name="seat_min"
              type="number"
              min={2}
              value={seatMin}
              onChange={(e) => setSeatMin(e.target.value)}
              disabled={isLive}
            />
            <p id={`${id}-sm-hint`} className="text-xs text-muted-foreground">Mniej osób = stolik się nie zapełni; zwykle 3–4.</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-sx`}>Najwięcej osób przy stole</Label>
            <Input
              id={`${id}-sx`}
              aria-describedby={`${id}-sx-hint`}
              name="seat_max"
              type="number"
              min={2}
              value={seatMax}
              onChange={(e) => setSeatMax(e.target.value)}
              disabled={isLive}
            />
            <p id={`${id}-sx-hint`} className="text-xs text-muted-foreground">Ile krzeseł ma jeden stolik.</p>
          </div>
        </div>
      </FormCard>

      <FormCard title="Rundy i przerwa">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-rc`}>Liczba rund</Label>
            <Input
              id={`${id}-rc`}
              aria-describedby={`${id}-rc-hint`}
              name="rounds_count"
              type="number"
              min={1}
              defaultValue={mixer.rounds_count}
              disabled={isLive}
            />
            <p id={`${id}-rc-hint`} className="text-xs text-muted-foreground">Ile razy uczestnicy zmieniają stoliki.</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-rm`}>Czas jednej rundy (min)</Label>
            <Input
              id={`${id}-rm`}
              aria-describedby={`${id}-rm-hint`}
              name="round_minutes"
              type="number"
              min={1}
              defaultValue={mixer.round_minutes}
              disabled={isLive}
            />
            <p id={`${id}-rm-hint`} className="text-xs text-muted-foreground">Np. 10–15 minut rozmowy.</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-br`}>Przerwa po rundzie nr</Label>
            <Input
              id={`${id}-br`}
              aria-describedby={`${id}-br-hint`}
              name="break_after_round"
              type="number"
              min={1}
              placeholder="brak"
              defaultValue={mixer.break_after_round ?? ""}
              disabled={isLive}
            />
            <p id={`${id}-br-hint`} className="text-xs text-muted-foreground">Np. 3 = przerwa po 3. rundzie. Puste = bez przerwy.</p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-bm`}>Czas przerwy (min)</Label>
            <Input
              id={`${id}-bm`}
              aria-describedby={`${id}-bm-hint`}
              name="break_minutes"
              type="number"
              min={0}
              defaultValue={mixer.break_minutes}
              disabled={isLive}
            />
            <p id={`${id}-bm-hint`} className="text-xs text-muted-foreground">Długość przerwy, np. 10 minut.</p>
          </div>
        </div>
      </FormCard>

      {state.status === "error" && (
        <p className="text-sm text-destructive">{state.message}</p>
      )}
      {state.status === "success" && (
        <p className="text-sm text-green-600 dark:text-green-400">Parametry zapisane.</p>
      )}

      <Button type="submit" disabled={isPending || isLive} className="self-start">
        {isPending ? "Zapisywanie..." : "Zapisz parametry"}
      </Button>
    </form>
  );
}

"use client";

import { useState, useTransition, useCallback } from "react";
import { redeemReward, issueRewardByToken } from "./actions";
import type { RewardForEdit } from "./reward-form-dialog";
import type { CheckInResult } from "@/lib/reception";
import { QrScanner } from "@/components/qr-scanner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CheckCircle2, Gift, QrCode, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";

type AttendeeOption = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  points: number;
};

type RedemptionRecord = { reward_id: string; attendee_id: string };

export function RedeemSection({
  eventId,
  rewards,
  attendees,
  existingRedemptions,
}: {
  eventId: string;
  rewards: RewardForEdit[];
  attendees: AttendeeOption[];
  existingRedemptions: RedemptionRecord[];
}) {
  // ── Tryb: ręczny dropdown lub skan QR ──────────────────────────────────────
  const [mode, setMode] = useState<"manual" | "qr">("manual");

  // ── Stan trybu ręcznego ───────────────────────────────────────────────────
  const [selectedAttendeeId, setSelectedAttendeeId] = useState<string>("");
  const [confirmRewardId, setConfirmRewardId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // ── Stan trybu QR ─────────────────────────────────────────────────────────
  const [qrRewardId, setQrRewardId] = useState<string>("");
  const [scannerOpen, setScannerOpen] = useState(false);

  // ── Helpers ───────────────────────────────────────────────────────────────
  const selectedAttendee = attendees.find((a) => a.id === selectedAttendeeId);
  const redemptionSet = new Set(
    existingRedemptions.map((r) => `${r.reward_id}::${r.attendee_id}`),
  );
  const affordableRewards = selectedAttendee
    ? rewards.filter((r) => selectedAttendee.points >= r.points_required)
    : [];
  const confirmReward = rewards.find((r) => r.id === confirmRewardId);

  function handleConfirm() {
    if (!confirmRewardId || !selectedAttendeeId) return;
    setError(null);
    setSuccessMsg(null);
    startTransition(async () => {
      const result = await redeemReward(eventId, confirmRewardId, selectedAttendeeId);
      setConfirmRewardId(null);
      if (result.status === "error") {
        setError(result.message ?? "Nie udało się wydać nagrody.");
      } else {
        setSuccessMsg(result.message ?? "Nagroda wydana.");
      }
    });
  }

  // onScan dla QrScanner — memoizowane żeby uniknąć restartu kamery przy re-renderach
  const handleQrScan = useCallback(
    async (checkInToken: string): Promise<CheckInResult> => {
      if (!qrRewardId) return { ok: false, error: "not_found" };
      return issueRewardByToken(eventId, qrRewardId, checkInToken);
    },
    [eventId, qrRewardId],
  );

  const modes = [
    { key: "manual" as const, label: "Ręcznie", icon: UserRound },
    { key: "qr" as const, label: "Skanuj QR", icon: QrCode },
  ];

  return (
    <>
      <section data-slot="card" className="flex flex-col gap-4 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
              <Gift className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-semibold leading-tight">Wydaj nagrodę uczestnikowi</h2>
              <p className="text-xs text-muted-foreground">Każdą nagrodę uczestnik może odebrać jeden raz.</p>
            </div>
          </div>
          {/* Przełącznik trybu */}
          <div className="flex rounded-full bg-muted p-1 text-sm max-sm:w-full" role="group" aria-label="Sposób wydania">
            {modes.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                aria-pressed={mode === key}
                onClick={() => { setMode(key); setError(null); setSuccessMsg(null); }}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 font-medium transition-colors",
                  mode === key
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* ── Tryb ręczny ── */}
        {mode === "manual" && (
          <>
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium">Uczestnik</label>
              <Select
                value={selectedAttendeeId}
                onValueChange={(v) => {
                  setSelectedAttendeeId(v);
                  setError(null);
                  setSuccessMsg(null);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Wybierz uczestnika…" />
                </SelectTrigger>
                <SelectContent>
                  {attendees.map((a) => {
                    const name =
                      [a.first_name, a.last_name].filter(Boolean).join(" ") || "Uczestnik";
                    return (
                      <SelectItem key={a.id} value={a.id}>
                        {name}
                        {a.company ? ` · ${a.company}` : ""} · {a.points} pkt
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            {selectedAttendee && (
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted-foreground">
                  Na koncie: <span className="font-semibold text-foreground">{selectedAttendee.points} pkt</span>
                  {" · "}nagrody w zasięgu: {affordableRewards.length} z {rewards.length}
                </p>
                {affordableRewards.length === 0 ? (
                  <p className="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">
                    Uczestnik nie ma wystarczającej liczby punktów na żadną nagrodę.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {affordableRewards.map((r) => {
                      const alreadyRedeemed = redemptionSet.has(
                        `${r.id}::${selectedAttendee.id}`,
                      );
                      const outOfStock = r.stock !== null && r.stock <= 0;
                      const disabled = alreadyRedeemed || outOfStock || isPending;

                      return (
                        <div
                          key={r.id}
                          className={cn(
                            "flex items-center justify-between gap-3 rounded-md border px-3 py-2.5",
                            (alreadyRedeemed || outOfStock) && "bg-muted/40",
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={cn(
                                "flex size-8 shrink-0 items-center justify-center rounded-lg",
                                alreadyRedeemed
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                                  : "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
                              )}
                              aria-hidden="true"
                            >
                              {alreadyRedeemed ? <CheckCircle2 className="size-4" /> : <Gift className="size-4" />}
                            </span>
                            <div className="flex min-w-0 flex-col gap-0.5">
                              <span className="text-sm font-medium leading-snug">{r.name}</span>
                              <span className="text-xs text-muted-foreground">
                                {r.points_required} pkt
                                {r.stock !== null ? ` · Magazyn: ${r.stock} szt.` : ""}
                                {alreadyRedeemed ? " · Już odebrana" : ""}
                              </span>
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant={alreadyRedeemed ? "outline" : "default"}
                            disabled={disabled}
                            onClick={() => setConfirmRewardId(r.id)}
                            className="shrink-0"
                          >
                            {alreadyRedeemed ? "Odebrana" : outOfStock ? "Brak" : "Wydaj"}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {error && (
              <p className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
            )}
            {successMsg && (
              <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                {successMsg}
              </p>
            )}
          </>
        )}

        {/* ── Tryb QR ── */}
        {mode === "qr" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium">Nagroda do wydania</label>
              <Select
                value={qrRewardId}
                onValueChange={setQrRewardId}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Wybierz nagrodę…" />
                </SelectTrigger>
                <SelectContent>
                  {rewards.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                      {r.stock !== null ? ` (magazyn: ${r.stock})` : ""}
                      {" · "}{r.points_required} pkt
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              onClick={() => setScannerOpen(true)}
              disabled={!qrRewardId}
              size="lg"
              className="w-full"
            >
              <QrCode className="size-4" aria-hidden="true" />
              Otwórz skaner
            </Button>
            <p className="text-xs text-muted-foreground">
              Wybierz nagrodę, a następnie zeskanuj kod QR uczestnika (ten sam kod co przy
              wejściu). System zidentyfikuje uczestnika i wyda nagrodę.
            </p>
          </div>
        )}
      </section>

      {/* Potwierdzenie wydania (tryb ręczny) */}
      <AlertDialog
        open={!!confirmRewardId}
        onOpenChange={(o) => {
          if (!o) setConfirmRewardId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Wydać nagrodę?</AlertDialogTitle>
            <AlertDialogDescription>
              Nagroda „{confirmReward?.name}” zostanie wydana uczestnikowi{" "}
              {[selectedAttendee?.first_name, selectedAttendee?.last_name]
                .filter(Boolean)
                .join(" ")}
              .
              {confirmReward?.stock !== null && (
                <span>
                  {" "}
                  Pozostały magazyn po wydaniu: {(confirmReward?.stock ?? 1) - 1} szt.
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Anuluj</AlertDialogCancel>
            <Button onClick={handleConfirm} disabled={isPending}>
              {isPending ? "Wydawanie..." : "Potwierdź"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Skaner QR (tryb QR) */}
      {scannerOpen && (
        <QrScanner
          onScan={handleQrScan}
          onClose={() => setScannerOpen(false)}
          title="Wydaj nagrodę przez QR"
          successLabel="Wydano"
          alreadyLabel="Już wydano"
          notApprovedLabel="Brak w magazynie lub za mało punktów"
        />
      )}
    </>
  );
}

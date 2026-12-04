"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import {
  B1_LABEL_SIZE,
  LABEL_FORMATS,
  PRINTER_UNSUPPORTED_MESSAGE,
  labelCanvasSize,
  labelFormat,
  printerErrorMessage,
  type BadgeLabelResult,
  type LabelFormatId,
} from "@/lib/badge-label-core";
import { drawBadgeLabel } from "@/lib/badge-label-canvas";
import {
  isBluetoothPrintingSupported,
  loadPrinterDriver,
  printBadgeLabel,
  printLabelWithSystemDialog,
} from "@/lib/badge-label-printer";

type PrinterMode = "b1" | "system";
const PREFS_KEY = "eventro:label-printer";

function readPrefs(): { mode?: PrinterMode; format?: LabelFormatId } {
  try {
    return JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "{}") as { mode?: PrinterMode; format?: LabelFormatId };
  } catch {
    return {};
  }
}

function writePrefs(mode: PrinterMode, format: LabelFormatId) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify({ mode, format }));
  } catch {
    // brak localStorage — wybór obowiązuje do zamknięcia okna
  }
}

/**
 * Podgląd i druk etykiety jednej osoby: na Niimbot B1 przez Bluetooth albo na dowolnej drukarce
 * przez systemowe okno drukowania (rozmiar etykiety do wyboru). Wybór drukarki jest zapamiętany
 * w tej przeglądarce. Dane są gotowe przed kliknięciem „Drukuj”, bo przeglądarka pokazuje okno
 * wyboru drukarki Bluetooth tylko bezpośrednio po kliknięciu.
 */
export function BadgeLabelDialog({
  attendeeId,
  loadLabel,
  onClose,
}: {
  attendeeId: string;
  loadLabel: (attendeeId: string) => Promise<BadgeLabelResult>;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [result, setResult] = useState<BadgeLabelResult | null>(null);
  const [bluetooth] = useState(isBluetoothPrintingSupported);
  const [mode, setMode] = useState<PrinterMode>(() => {
    const saved = typeof window === "undefined" ? {} : readPrefs();
    return saved.mode ?? (isBluetoothPrintingSupported() ? "b1" : "system");
  });
  const [formatId, setFormatId] = useState<LabelFormatId>(() =>
    labelFormat(typeof window === "undefined" ? undefined : readPrefs().format).id,
  );
  const [printing, setPrinting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const format = labelFormat(formatId);

  useEffect(() => {
    let cancelled = false;
    void loadLabel(attendeeId)
      .catch((): BadgeLabelResult => ({ ok: false, error: "Nie udało się przygotować etykiety." }))
      .then((res) => {
        if (!cancelled) setResult(res);
      });
    return () => {
      cancelled = true;
    };
  }, [attendeeId, loadLabel]);

  useEffect(() => {
    if (mode === "b1" && bluetooth) void loadPrinterDriver();
  }, [mode, bluetooth]);

  useEffect(() => {
    if (!result?.ok || !canvas.current) return;
    drawBadgeLabel(
      canvas.current,
      result.label,
      mode === "b1" ? { w: B1_LABEL_SIZE.w_px, h: B1_LABEL_SIZE.h_px } : labelCanvasSize(format),
    );
  }, [result, mode, format]);

  function changeMode(next: PrinterMode) {
    setMode(next);
    setStatus(null);
    writePrefs(next, formatId);
  }

  function changeFormat(next: LabelFormatId) {
    setFormatId(next);
    setStatus(null);
    writePrefs(mode, next);
  }

  async function print() {
    if (!canvas.current || !result?.ok) return;
    setPrinting(true);
    setStatus(null);
    try {
      if (mode === "b1") {
        await printBadgeLabel(canvas.current);
        setStatus({ ok: true, text: "Wydrukowano." });
      } else {
        await printLabelWithSystemDialog(canvas.current, format, `Identyfikator — ${result.label.name}`);
        setStatus({ ok: true, text: "Otworzono okno drukowania. Wybierz drukarkę i rozmiar papieru jak etykieta." });
      }
    } catch (e) {
      const text = mode === "b1" ? printerErrorMessage(e) : "Nie udało się otworzyć okna drukowania.";
      if (text) setStatus({ ok: false, text });
    } finally {
      setPrinting(false);
    }
  }

  const canPrint = result?.ok && !printing && (mode === "system" || bluetooth);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent showCloseButton={false}>
        <DialogTitle>Drukuj identyfikator</DialogTitle>
        <DialogDescription>
          {mode === "b1"
            ? "Etykieta 50 × 30 mm na drukarkę Niimbot B1 (Bluetooth)."
            : `Etykieta ${format.w_mm} × ${format.h_mm} mm na drukarkę zainstalowaną w komputerze.`}
        </DialogDescription>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="label-printer" className="text-sm font-medium">
              Drukarka
            </label>
            <select
              id="label-printer"
              value={mode}
              onChange={(e) => changeMode(e.target.value === "system" ? "system" : "b1")}
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
            >
              <option value="b1">Niimbot B1 (Bluetooth)</option>
              <option value="system">Inna drukarka (okno drukowania)</option>
            </select>
          </div>
          {mode === "system" && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="label-format" className="text-sm font-medium">
                Rozmiar etykiety
              </label>
              <select
                id="label-format"
                value={formatId}
                onChange={(e) => changeFormat(labelFormat(e.target.value).id)}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
              >
                {LABEL_FORMATS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {!result && (
          <div className="flex h-40 items-center justify-center">
            <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Przygotowywanie etykiety" />
          </div>
        )}
        {result && !result.ok && <p className="text-sm text-destructive">{result.error}</p>}
        {result?.ok && (
          <canvas
            ref={canvas}
            role="img"
            aria-label={`Podgląd etykiety: ${result.label.name}`}
            className="mx-auto w-full max-w-[384px] rounded-md border bg-white"
          />
        )}

        {mode === "b1" && !bluetooth && <p className="text-sm text-muted-foreground">{PRINTER_UNSUPPORTED_MESSAGE}</p>}
        {mode === "system" && (
          <p className="text-xs text-muted-foreground">
            Działa z Brother QL, Dymo, Zebra i każdą drukarką zainstalowaną w systemie. W oknie drukowania wybierz
            drukarkę, rozmiar papieru jak etykieta, skalę 100% i bez marginesów.
          </p>
        )}
        {status && (
          <p role="status" className={status.ok ? "text-sm text-green-700 dark:text-green-400" : "text-sm text-destructive"}>
            {status.text}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={printing}>
            Zamknij
          </Button>
          <Button onClick={() => void print()} disabled={!canPrint}>
            {printing ? <Loader2 className="size-4 animate-spin" /> : <Printer className="size-4" />}
            {printing ? "Drukowanie…" : status?.ok && mode === "b1" ? "Drukuj ponownie" : "Drukuj"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

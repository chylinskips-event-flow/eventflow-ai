// Druk na Niimbot B1 przez Web Bluetooth (Chrome/Edge, HTTPS). Sterownik ustawia window.Niimbot
// i trzyma połączenie, więc okno wyboru drukarki pojawia się tylko przy pierwszym wydruku.
import { B1_LABEL_SIZE, B1_PRINTER_MODEL, labelPrintHtml, type LabelFormat } from "@/lib/badge-label-core";

type NiimbotDriver = {
  printImage: (url: string, opts: { model: typeof B1_PRINTER_MODEL; size: typeof B1_LABEL_SIZE; copies: number }) => Promise<void>;
};

export const isBluetoothPrintingSupported = () => typeof navigator !== "undefined" && "bluetooth" in navigator;

export async function loadPrinterDriver(): Promise<NiimbotDriver> {
  await import("niimbot-web-bluetooth");
  return (window as unknown as { Niimbot: NiimbotDriver }).Niimbot;
}

export async function printBadgeLabel(canvas: HTMLCanvasElement): Promise<void> {
  const driver = await loadPrinterDriver();
  await driver.printImage(canvas.toDataURL("image/png"), { model: B1_PRINTER_MODEL, size: B1_LABEL_SIZE, copies: 1 });
}

/**
 * Druk na dowolnej drukarce: ukryta ramka ze stroną w rozmiarze etykiety i systemowe okno
 * drukowania (tam wybiera się drukarkę i rozmiar papieru, jeśli sterownik go nie dobierze).
 */
export function printLabelWithSystemDialog(canvas: HTMLCanvasElement, format: LabelFormat, title: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    if (!doc || !win) {
      frame.remove();
      reject(new Error("print frame unavailable"));
      return;
    }
    doc.open();
    doc.write(labelPrintHtml(canvas.toDataURL("image/png"), format, title));
    doc.close();
    const img = doc.querySelector("img");
    const go = () => {
      try {
        win.focus();
        win.print();
        resolve();
      } catch (e) {
        reject(e);
      } finally {
        // Część przeglądarek drukuje asynchronicznie — ramkę sprzątamy z opóźnieniem.
        window.setTimeout(() => frame.remove(), 60_000);
      }
    };
    if (img && !img.complete) img.onload = go;
    else go();
  });
}

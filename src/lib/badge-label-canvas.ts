// Rysowanie etykiety identyfikatora w przeglądarce. Wynik jest już czarno-biały (1 bit), więc
// podgląd pokazuje dokładnie to, co wydrukuje termiczna drukarka.
import QRCode from "qrcode";
import { B1_LABEL_SIZE, fitText, type BadgeLabelData } from "@/lib/badge-label-core";

const BASE_MARGIN = 12;
const BASE_QR_BOX = 136;
const BASE_QR_GAP = 10;
const FONT = "Arial, Helvetica, sans-serif";

/**
 * Rysuje etykietę w rozmiarze `size` (domyślnie B1 50×30 mm, 384×240 px). Wymiary układu
 * skalują się od wysokości wzorcowej etykiety B1 (240 px).
 */
export function drawBadgeLabel(
  canvas: HTMLCanvasElement,
  label: BadgeLabelData,
  size: { w: number; h: number } = { w: B1_LABEL_SIZE.w_px, h: B1_LABEL_SIZE.h_px },
) {
  const { w, h } = size;
  const k = h / B1_LABEL_SIZE.h_px;
  const MARGIN = Math.round(BASE_MARGIN * k);
  const QR_BOX = Math.round(BASE_QR_BOX * k);
  const QR_GAP = Math.round(BASE_QR_GAP * k);
  const sz = (list: number[]) => list.map((n) => Math.round(n * k));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "top";

  // QR: całkowita wielokrotność modułu — bez wygładzania, czytelny po wydruku.
  const qr = QRCode.create(label.qrUrl, { errorCorrectionLevel: "M" });
  const count = qr.modules.size;
  const scale = Math.floor(QR_BOX / count);
  const qrSize = count * scale;
  const qrX = w - MARGIN - qrSize;
  const qrY = Math.round((h - qrSize) / 2);
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.modules.get(row, col)) ctx.fillRect(qrX + col * scale, qrY + row * scale, scale, scale);
    }
  }

  const maxWidth = qrX - QR_GAP - MARGIN;
  const measure = (weight: string) => (text: string, size: number) => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    return ctx.measureText(text).width;
  };
  const write = (weight: string, size: number, lines: string[], top: number) => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    const lineHeight = Math.round(size * 1.15);
    lines.forEach((line, i) => ctx.fillText(line, MARGIN, top + i * lineHeight));
    return top + lines.length * lineHeight;
  };

  const event = fitText(label.eventName, { maxWidth, maxLines: 1, sizes: sz([18, 16]) }, measure("normal"));
  const eventTop = h - MARGIN - Math.round(event.size * 1.15);
  write("normal", event.size, event.lines, eventTop);

  const name = fitText(label.name, { maxWidth, maxLines: 3, sizes: sz([38, 34, 30, 26, 22, 20, 18]) }, measure("bold"));
  let y = write("bold", name.size, name.lines, MARGIN);
  if (label.company) {
    const company = fitText(label.company, { maxWidth, maxLines: 2, sizes: sz([20, 18]) }, measure("normal"));
    const lines = company.lines.slice(0, Math.max(1, Math.floor((eventTop - y - Math.round(6 * k)) / Math.round(company.size * 1.15))));
    y += Math.round(6 * k);
    if (y + Math.round(company.size * 1.15) <= eventTop) write("normal", company.size, lines, y);
  }

  // Ten sam próg, którego używa sterownik drukarki.
  const image = ctx.getImageData(0, 0, w, h);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const value = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] < 128 ? 0 : 255;
    px[i] = px[i + 1] = px[i + 2] = value;
    px[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

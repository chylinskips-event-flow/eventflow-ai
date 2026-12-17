import QRCode from "qrcode";

interface CheckinQrProps {
  checkInToken: string;
  size?: number;
  className?: string;
}

// Kod QR (PNG jako data-URL) dla tego samego tekstu i opcji jest zawsze taki sam, a rysowanie
// i kompresja PNG idą synchronicznie na pętli zdarzeń przy każdym wyświetleniu panelu uczestnika.
// Pamiętamy więc gotowe data-URL w ograniczonej pamięci procesu (LRU). Klucz to tekst + opcje.
const QR_MEMO_MAX = 500;
const qrMemo = new Map<string, string>();

type QrOptions = { width: number; margin: number; errorCorrectionLevel?: "L" | "M" | "Q" | "H" };

/** QRCode.toDataURL z pamięcią LRU (wynik identyczny jak bez pamięci). */
export async function qrDataUrl(text: string, options: QrOptions): Promise<string> {
  const key = `${options.width}|${options.margin}|${options.errorCorrectionLevel ?? ""}|${text}`;
  const hit = qrMemo.get(key);
  if (hit !== undefined) {
    // Odświeżenie pozycji: ostatnio użyty na końcu kolejności.
    qrMemo.delete(key);
    qrMemo.set(key, hit);
    return hit;
  }
  const dataUrl = await QRCode.toDataURL(text, options);
  qrMemo.delete(key);
  if (qrMemo.size >= QR_MEMO_MAX) {
    const oldest = qrMemo.keys().next().value;
    if (oldest !== undefined) qrMemo.delete(oldest);
  }
  qrMemo.set(key, dataUrl);
  return dataUrl;
}

/** Tylko do testów. */
export function qrMemoSizeForTests(): number {
  return qrMemo.size;
}

export async function CheckinQr({ checkInToken, size = 240, className }: CheckinQrProps) {
  const dataUrl = await qrDataUrl(checkInToken, {
    width: size,
    margin: 2,
    errorCorrectionLevel: "M",
  });

  return (
    <img
      src={dataUrl}
      alt="Kod QR wejścia"
      width={size}
      height={size}
      className={className}
    />
  );
}

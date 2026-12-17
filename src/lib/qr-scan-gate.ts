// Decyzja skanera QR, czy wysłać odczytany kod do serwera (czysta logika, bez kamery i Reacta).
// - Póki poprzednie wywołanie trwa, nie wysyłamy nic (bez równoległych akcji serwera).
// - Ten sam kod nie jest wysyłany ponownie przez repeatMs albo dopóki nie zniknie z kadru
//   (kilka kolejnych klatek bez kodu) — kod trzymany przed kamerą nie generuje akcji co chwilę.
// - Po błędzie sieci/serwera ten sam kod można ponowić po retryMs, bez odsuwania go z kadru.

export const QR_REPEAT_MS = 15_000;
export const QR_RETRY_AFTER_ERROR_MS = 3_000;
/** Tyle analizowanych klatek z rzędu bez kodu = kod zniknął z kadru. */
export const QR_FRAMES_TO_FORGET = 10;
/** Szerokość, do której zmniejszamy analizowaną klatkę (pełne 1080p obciąża słabe telefony). */
export const QR_ANALYSIS_MAX_WIDTH = 640;

export type ScanGate = {
  /** Wynik analizy klatki (kod albo null); zwraca kod do wysłania albo null. */
  onFrame(token: string | null, now: number): string | null;
  /** Wywołanie zakończone; failed = błąd sieci/serwera (wolno ponowić szybciej). */
  done(now: number, failed?: boolean): void;
};

export function createScanGate(
  opts: { repeatMs?: number; retryMs?: number; framesToForget?: number } = {},
): ScanGate {
  const repeatMs = opts.repeatMs ?? QR_REPEAT_MS;
  const retryMs = opts.retryMs ?? QR_RETRY_AFTER_ERROR_MS;
  const framesToForget = opts.framesToForget ?? QR_FRAMES_TO_FORGET;
  let busy = false;
  let lastToken = "";
  let blockedUntil = 0;
  let framesWithout = 0;

  return {
    onFrame(token, now) {
      if (!token) {
        framesWithout += 1;
        if (framesWithout >= framesToForget) lastToken = "";
        return null;
      }
      framesWithout = 0;
      if (busy) return null;
      if (token === lastToken && now < blockedUntil) return null;
      busy = true;
      lastToken = token;
      blockedUntil = now + repeatMs;
      return token;
    },
    done(now, failed = false) {
      busy = false;
      if (failed) blockedUntil = Math.min(blockedUntil, now + retryMs);
    },
  };
}

/** Wymiary analizowanej klatki: proporcjonalnie zmniejszone do maxWidth, bez powiększania. */
export function analysisSize(
  videoWidth: number,
  videoHeight: number,
  maxWidth: number = QR_ANALYSIS_MAX_WIDTH,
): { width: number; height: number } {
  const scale = videoWidth > maxWidth ? maxWidth / videoWidth : 1;
  return { width: Math.round(videoWidth * scale), height: Math.round(videoHeight * scale) };
}

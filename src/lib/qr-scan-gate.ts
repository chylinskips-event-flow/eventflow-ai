// Decyzja skanera QR, czy wysłać odczytany kod do serwera (czysta logika, bez kamery i Reacta).
// - Póki poprzednie wywołanie trwa, nie wysyłamy nic (bez równoległych akcji serwera).
// - Ten sam kod jest zablokowany co najmniej minBlockMs od wysłania, niezależnie od klatek —
//   chwilowa utrata dekodowania tuż po sukcesie nie wyśle identyfikatora drugi raz
//   (obsługa widziałaby „już zameldowany”).
// - Potem ten sam kod wraca dopiero po repeatMs albo gdy zniknął z kadru: przez forgetMs
//   nie był odczytany. Czas trwania wywołania się nie liczy — nieobecność mierzymy od jego końca.
// - Po błędzie sieci/serwera ten sam kod można ponowić po retryMs, bez odsuwania go z kadru.

export const QR_REPEAT_MS = 15_000;
export const QR_RETRY_AFTER_ERROR_MS = 3_000;
/** Minimalna blokada tego samego kodu od wysłania, bez względu na zgubione klatki. */
export const QR_MIN_BLOCK_MS = 3_000;
/** Tyle czasu bez odczytu kodu (poza trwającym wywołaniem) = kod zniknął z kadru. */
export const QR_FORGET_AFTER_MS = 1_500;
/** Szerokość, do której zmniejszamy analizowaną klatkę (pełne 1080p obciąża słabe telefony). */
export const QR_ANALYSIS_MAX_WIDTH = 640;

export type ScanGate = {
  /** Wynik analizy klatki (kod albo null); zwraca kod do wysłania albo null. */
  onFrame(token: string | null, now: number): string | null;
  /** Wywołanie zakończone; failed = błąd sieci/serwera (wolno ponowić szybciej). */
  done(now: number, failed?: boolean): void;
};

export function createScanGate(
  opts: { repeatMs?: number; retryMs?: number; minBlockMs?: number; forgetMs?: number } = {},
): ScanGate {
  const repeatMs = opts.repeatMs ?? QR_REPEAT_MS;
  const retryMs = opts.retryMs ?? QR_RETRY_AFTER_ERROR_MS;
  const minBlockMs = opts.minBlockMs ?? QR_MIN_BLOCK_MS;
  const forgetMs = opts.forgetMs ?? QR_FORGET_AFTER_MS;
  let busy = false;
  let lastToken = "";
  let sentAt = 0;
  let blockedUntil = 0;
  /** Ostatni moment, w którym lastToken był w kadrze (albo koniec wywołania). */
  let lastSeenAt = 0;

  return {
    onFrame(token, now) {
      if (!token) return null;
      if (busy) {
        if (token === lastToken) lastSeenAt = now;
        return null;
      }
      if (token === lastToken) {
        const absentFor = now - lastSeenAt;
        lastSeenAt = now;
        if (now < sentAt + minBlockMs) return null;
        if (now < blockedUntil && absentFor < forgetMs) return null;
      }
      busy = true;
      lastToken = token;
      sentAt = now;
      lastSeenAt = now;
      blockedUntil = now + repeatMs;
      return token;
    },
    done(now, failed = false) {
      busy = false;
      // Nieobecność w kadrze liczymy dopiero od końca wywołania.
      lastSeenAt = Math.max(lastSeenAt, now);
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

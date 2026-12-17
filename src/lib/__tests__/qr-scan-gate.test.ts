import { describe, expect, it } from "vitest";
import {
  analysisSize,
  createScanGate,
  QR_FORGET_AFTER_MS,
  QR_MIN_BLOCK_MS,
  QR_REPEAT_MS,
} from "@/lib/qr-scan-gate";

// Skaner QR: bez równoległych wywołań i bez ponawiania tego samego kodu trzymanego w kadrze.

describe("createScanGate", () => {
  it("pierwszy odczyt kodu idzie do serwera", () => {
    const g = createScanGate();
    expect(g.onFrame("tok-a", 0)).toBe("tok-a");
  });

  it("póki poprzednie wywołanie trwa, nic nie jest wysyłane (także inny kod)", () => {
    const g = createScanGate();
    g.onFrame("tok-a", 0);
    expect(g.onFrame("tok-b", 100)).toBeNull();
    expect(g.onFrame("tok-a", QR_REPEAT_MS + 1)).toBeNull();
    g.done(QR_REPEAT_MS + 2);
    expect(g.onFrame("tok-b", QR_REPEAT_MS + 3)).toBe("tok-b");
  });

  it("ten sam kod trzymany w kadrze nie wraca przez 15 s, potem wraca", () => {
    const g = createScanGate();
    g.onFrame("tok-a", 0);
    g.done(200);
    // Kod cały czas w kadrze (odczyt co ~100 ms, z pojedynczymi zgubionymi klatkami).
    for (let t = 300; t < QR_REPEAT_MS - 1; t += 100) {
      expect(g.onFrame("tok-a", t)).toBeNull();
      g.onFrame(null, t + 50);
    }
    expect(g.onFrame("tok-a", QR_REPEAT_MS - 1)).toBeNull();
    expect(g.onFrame("tok-a", QR_REPEAT_MS)).toBe("tok-a");
  });

  it("inny kod po zakończeniu wywołania idzie od razu", () => {
    const g = createScanGate();
    g.onFrame("tok-a", 0);
    g.done(200);
    expect(g.onFrame("tok-b", 300)).toBe("tok-b");
  });

  it("kod, który zniknął z kadru (>= 1,5 s bez odczytu), można zeskanować ponownie", () => {
    const g = createScanGate();
    g.onFrame("tok-a", 0);
    g.done(200);
    for (let t = 300; t < 3_500; t += 17) g.onFrame(null, t);
    expect(g.onFrame("tok-a", 3_500)).toBe("tok-a");
  });

  it("krótka przerwa w dekodowaniu tuż po sukcesie nie wysyła kodu ponownie", () => {
    const g = createScanGate();
    g.onFrame("tok-a", 0);
    g.done(150);
    // ~10 klatek bez kodu (ok. 170 ms) — dawniej wystarczało, by „zapomnieć” kod.
    for (let t = 160; t <= 330; t += 17) g.onFrame(null, t);
    expect(g.onFrame("tok-a", 340)).toBeNull();
    expect(g.onFrame("tok-a", 2_000)).toBeNull();
  });

  it("ten sam kod zablokowany min. 3 s od wysłania, nawet po dłuższej nieobecności", () => {
    const g = createScanGate();
    g.onFrame("tok-a", 0);
    g.done(100);
    // 2,8 s bez kodu (> 1,5 s), ale od wysłania nie minęły 3 s.
    expect(g.onFrame("tok-a", QR_MIN_BLOCK_MS - 100)).toBeNull();
    // Kod był właśnie w kadrze — nie zniknął, więc dalej blokada do 15 s.
    expect(g.onFrame("tok-a", QR_MIN_BLOCK_MS + 100)).toBeNull();
  });

  it("czas trwania wywołania nie liczy się jako nieobecność kodu w kadrze", () => {
    const g = createScanGate();
    g.onFrame("tok-a", 0);
    // Długie wywołanie (4 s) bez odczytów kodu.
    for (let t = 17; t < 4_000; t += 17) g.onFrame(null, t);
    g.done(4_000);
    expect(g.onFrame("tok-a", 4_000 + QR_FORGET_AFTER_MS - 1)).toBeNull();
    for (let t = 5_510; t < 6_999; t += 17) g.onFrame(null, t);
    // Ostatni odczyt był o 5499 — 1,5 s później kod uznajemy za nowy.
    expect(g.onFrame("tok-a", 5_499 + QR_FORGET_AFTER_MS)).toBe("tok-a");
  });

  it("po błędzie sieci/serwera ten sam kod można ponowić po 3 s", () => {
    const g = createScanGate();
    g.onFrame("tok-a", 0);
    g.done(1_000, true);
    expect(g.onFrame("tok-a", 2_000)).toBeNull();
    expect(g.onFrame("tok-a", 4_000)).toBe("tok-a");
  });
});

describe("analysisSize", () => {
  it("klatka 1080p zmniejszona do 640 px szerokości z zachowaniem proporcji", () => {
    expect(analysisSize(1920, 1080)).toEqual({ width: 640, height: 360 });
    expect(analysisSize(1080, 1920)).toEqual({ width: 640, height: 1138 });
  });

  it("mniejsza klatka bez zmian", () => {
    expect(analysisSize(480, 640)).toEqual({ width: 480, height: 640 });
  });
});

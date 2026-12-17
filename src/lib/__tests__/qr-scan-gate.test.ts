import { describe, expect, it } from "vitest";
import { analysisSize, createScanGate, QR_FRAMES_TO_FORGET, QR_REPEAT_MS } from "@/lib/qr-scan-gate";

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
    expect(g.onFrame("tok-a", 3_500)).toBeNull();
    expect(g.onFrame("tok-a", QR_REPEAT_MS - 1)).toBeNull();
    expect(g.onFrame("tok-a", QR_REPEAT_MS)).toBe("tok-a");
  });

  it("inny kod po zakończeniu wywołania idzie od razu", () => {
    const g = createScanGate();
    g.onFrame("tok-a", 0);
    g.done(200);
    expect(g.onFrame("tok-b", 300)).toBe("tok-b");
  });

  it("kod, który zniknął z kadru (kilka klatek bez kodu), można zeskanować ponownie od razu", () => {
    const g = createScanGate();
    g.onFrame("tok-a", 0);
    g.done(200);
    for (let i = 0; i < QR_FRAMES_TO_FORGET - 1; i++) g.onFrame(null, 300 + i);
    expect(g.onFrame("tok-a", 400)).toBeNull(); // pojedyncze zgubione klatki to nie „zniknął”
    for (let i = 0; i < QR_FRAMES_TO_FORGET; i++) g.onFrame(null, 500 + i);
    expect(g.onFrame("tok-a", 600)).toBe("tok-a");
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

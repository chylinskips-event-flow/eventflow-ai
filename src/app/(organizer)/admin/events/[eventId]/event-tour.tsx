"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { GraduationCap, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TOUR_STEPS, TOUR_DONE_KEY, TOUR_START_EVENT, shouldAutoStartTour } from "@/lib/event-tour";

type Rect = { top: number; left: number; width: number; height: number };

const PAD = 6;
const CARD_W = 340;

function readDone(): boolean {
  try {
    return window.localStorage.getItem(TOUR_DONE_KEY) === "1";
  } catch {
    return true; // bez localStorage nie pokazujemy samouczka przy każdym wejściu
  }
}

function markDone() {
  try {
    window.localStorage.setItem(TOUR_DONE_KEY, "1");
  } catch {
    // brak localStorage — samouczek może pojawić się ponownie
  }
}

/** Przycisk „Samouczek” w górnym pasku panelu wydarzenia. */
export function TourButton() {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => window.dispatchEvent(new Event(TOUR_START_EVENT))}
      title="Samouczek: gdzie co jest w panelu"
    >
      <GraduationCap className="size-4" />
      <span className="max-sm:sr-only">Samouczek</span>
    </Button>
  );
}

/**
 * Przewodnik po panelu wydarzenia: dymki krok po kroku przy kolejnych pozycjach menu.
 * Startuje sam przy pierwszym wejściu do panelu wydarzenia (zapamiętane w przeglądarce),
 * można go pominąć (Esc) i uruchomić ponownie przyciskiem „Samouczek”. Na telefonie menu
 * jest schowane — kroki pokazują się wtedy jako karta na dole ekranu.
 */
export function EventTour() {
  const [step, setStep] = useState<number | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    markDone();
    setStep(null);
  }, []);

  useEffect(() => {
    const start = () => setStep(0);
    window.addEventListener(TOUR_START_EVENT, start);
    const params = new URLSearchParams(window.location.search);
    let frame = 0;
    if (
      shouldAutoStartTour({
        done: readDone(),
        automated: navigator.webdriver === true,
        forced: params.get("samouczek") === "1",
      })
    ) {
      frame = window.requestAnimationFrame(start);
    }
    return () => {
      window.removeEventListener(TOUR_START_EVENT, start);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  const current = step === null ? null : TOUR_STEPS[step];

  // Pozycja podświetlenia: element z data-tour, jeśli jest widoczny (na telefonie menu jest schowane).
  useLayoutEffect(() => {
    if (!current) return;
    const measure = () => {
      const el = current.target ? document.querySelector<HTMLElement>(`[data-tour="${current.target}"]`) : null;
      const r = el?.getBoundingClientRect();
      setRect(r && r.width > 0 && r.height > 0 ? { top: r.top, left: r.left, width: r.width, height: r.height } : null);
    };
    const el = current.target ? document.querySelector<HTMLElement>(`[data-tour="${current.target}"]`) : null;
    el?.scrollIntoView({ block: "nearest" });
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [current]);

  useEffect(() => {
    if (step === null) return;
    cardRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") setStep((s) => (s === null ? s : Math.min(s + 1, TOUR_STEPS.length - 1)));
      if (e.key === "ArrowLeft") setStep((s) => (s === null ? s : Math.max(s - 1, 0)));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [step, close]);

  if (step === null || !current) return null;
  const last = step === TOUR_STEPS.length - 1;

  // Karta obok podświetlenia (po prawej od menu, pod przyciskami u góry); bez celu — na środku/na dole.
  let cardStyle: React.CSSProperties | undefined;
  if (rect && typeof window !== "undefined") {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const right = rect.left + rect.width + 16;
    if (right + CARD_W <= vw - 8) {
      cardStyle = { top: Math.min(Math.max(8, rect.top - 8), vh - 280), left: right };
    } else {
      cardStyle = { top: Math.min(rect.top + rect.height + 12, vh - 280), left: Math.max(8, Math.min(rect.left + rect.width - CARD_W, vw - CARD_W - 8)) };
    }
  }

  return (
    <div className="fixed inset-0 z-[60] print:hidden">
      {/* Przyciemnienie z „okienkiem” wokół elementu (cień poza ramką). Klik w tło nie zamyka. */}
      {rect ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-xl ring-2 ring-primary transition-all duration-200"
          style={{
            top: rect.top - PAD,
            left: rect.left - PAD,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
            boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.55)",
          }}
        />
      ) : (
        <div aria-hidden="true" className="absolute inset-0 bg-black/55" />
      )}

      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        tabIndex={-1}
        data-tour-card=""
        className={
          cardStyle
            ? "absolute w-[340px] max-w-[calc(100vw-16px)] rounded-2xl border bg-card p-5 shadow-xl outline-none"
            : "absolute inset-x-4 bottom-4 mx-auto max-w-md rounded-2xl border bg-card p-5 shadow-xl outline-none sm:inset-x-0 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2"
        }
        style={cardStyle}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-medium text-muted-foreground">
            Krok {step + 1} z {TOUR_STEPS.length}
          </p>
          <button
            type="button"
            onClick={close}
            className="-mt-1 -mr-1 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Zamknij samouczek"
          >
            <X className="size-4" />
          </button>
        </div>
        <h2 id="tour-title" className="mt-1 text-base font-semibold">
          {current.title}
        </h2>
        <p id="tour-text" className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          {current.text}
          {!rect && current.mobileHint && <span className="mt-1.5 block">{current.mobileHint}</span>}
        </p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={close}>
            {last ? "Zamknij" : "Pomiń"}
          </Button>
          <div className="flex gap-2">
            {step > 0 && (
              <Button type="button" variant="outline" size="sm" onClick={() => setStep(step - 1)}>
                Wstecz
              </Button>
            )}
            <Button type="button" size="sm" onClick={() => (last ? close() : setStep(step + 1))}>
              {last ? "Zaczynamy" : "Dalej"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

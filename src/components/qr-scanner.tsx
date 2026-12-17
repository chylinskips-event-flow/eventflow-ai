"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Camera, X, CheckCircle2, AlertCircle, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CheckInResult } from "@/lib/reception";
import {
  QR_SCAN_ERROR_MESSAGE,
  RECEPTION_LINK_INACTIVE_MESSAGE,
  RECEPTION_LINK_INACTIVE_TITLE,
} from "@/lib/reception-feedback";
import { analysisSize, createScanGate } from "@/lib/qr-scan-gate";

type ScanFeedback =
  | { type: "idle" }
  | { type: "scanning" }
  | { type: "success"; name: string }
  | { type: "already"; name: string; checkedInAt: string }
  | { type: "not_found" }
  | { type: "not_approved" }
  | { type: "no_access"; name: string }
  | { type: "link_inactive" }
  | { type: "error" }
  | { type: "camera_error"; message: string };

interface QrScannerProps {
  onScan: (checkInToken: string) => Promise<CheckInResult>;
  onClose: () => void;
  title?: string;
  successLabel?: string;
  alreadyLabel?: string;
  notApprovedLabel?: string;
  noAccessLabel?: string;
}

export function QrScanner({
  onScan,
  onClose,
  title,
  successLabel,
  alreadyLabel,
  notApprovedLabel,
  noAccessLabel,
}: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const [feedback, setFeedback] = useState<ScanFeedback>({ type: "idle" });

  // Po każdym skanie strona się odświeża i akcja dostaje nową referencję. Trzymamy ją w refie,
  // żeby kamera nie startowała od nowa i nie kasowała komunikatu o wyniku skanu.
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  const stopCamera = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const handleClose = useCallback(() => {
    stopCamera();
    onClose();
  }, [stopCamera, onClose]);

  useEffect(() => {
    let active = true;
    // Jedno wywołanie naraz; ten sam kod nie wraca do serwera, póki jest w kadrze (do 15 s).
    const gate = createScanGate();
    let jsQR: typeof import("jsqr").default | null = null;
    let ctx: CanvasRenderingContext2D | null = null;

    async function startCamera() {
      // jsQR ładowany raz na uruchomienie kamery (równolegle z prośbą o dostęp), nie w każdej klatce.
      const jsqrModule = import("jsqr");
      jsqrModule.catch(() => {});
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        jsQR = (await jsqrModule).default;
        if (!active) return;
        setFeedback({ type: "scanning" });
        tick();
      } catch (err) {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const message =
          err instanceof Error && err.name === "NotAllowedError"
            ? "Brak uprawnień do kamery. Zezwól na dostęp i odśwież stronę."
            : "Nie udało się uruchomić kamery.";
        setFeedback({ type: "camera_error", message });
      }
    }

    function tick() {
      if (!active) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || !jsQR || video.readyState < 2 || !video.videoWidth) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      // Analizujemy klatkę zmniejszoną do ~640 px szerokości — kod QR z bliska nadal się odczyta,
      // a dekodowanie pełnego 1080p nie dławi słabszych telefonów.
      const { width, height } = analysisSize(video.videoWidth, video.videoHeight);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        ctx = null;
      }
      ctx ??= canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      ctx.drawImage(video, 0, 0, width, height);
      const imageData = ctx.getImageData(0, 0, width, height);
      const code = jsQR(imageData.data, imageData.width, imageData.height);

      const token = gate.onFrame(code?.data || null, Date.now());
      if (token) void handleToken(token);

      rafRef.current = requestAnimationFrame(tick);
    }

    async function handleToken(token: string) {
      let failed = false;
      try {
        const result = await onScanRef.current(token);
        if (!result.ok && result.error === "link_inactive") {
          // Link wyłączony — kolejne skany nic nie zmienią: zatrzymujemy kamerę i zostawiamy komunikat.
          active = false;
          cancelAnimationFrame(rafRef.current);
          streamRef.current?.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          setFeedback({ type: "link_inactive" });
          return;
        }
        if (result.ok) {
          if (result.alreadyCheckedIn) {
            setFeedback({ type: "already", name: result.name, checkedInAt: result.checkedInAt });
          } else {
            setFeedback({ type: "success", name: result.name });
          }
        } else if (result.error === "no_access") {
          setFeedback({ type: "no_access", name: result.name });
        } else {
          setFeedback({ type: result.error === "not_approved" ? "not_approved" : "not_found" });
        }
        // Clear feedback after 3s, resume scanning feedback
        setTimeout(() => {
          if (active) setFeedback({ type: "scanning" });
        }, 3000);
      } catch {
        // Błąd sieci / serwera — skaner działa dalej, ale pokazujemy, że skan się nie zapisał.
        failed = true;
        if (!active) return;
        setFeedback({ type: "error" });
        setTimeout(() => {
          if (active) setFeedback({ type: "scanning" });
        }, 3000);
      } finally {
        // Dopiero teraz skaner może wysłać kolejny kod (po błędzie ten sam — szybciej).
        gate.done(Date.now(), failed);
      }
    }

    startCamera();
    return () => {
      active = false;
      cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-3">
        <span className="text-sm font-medium text-white">{title ?? "Skaner QR"}</span>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleClose}
          className="text-white hover:bg-white/10"
          aria-label="Zamknij skaner"
        >
          <X className="size-5" />
        </Button>
      </div>

      {/* Video */}
      <div className="relative flex-1">
        <video
          ref={videoRef}
          playsInline
          muted
          className="size-full object-cover"
        />
        {/* Hidden canvas for frame decoding */}
        <canvas ref={canvasRef} className="hidden" />

        {/* Viewfinder overlay */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="size-56 rounded-xl border-2 border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
        </div>
      </div>

      {/* Feedback bar */}
      <div className="min-h-[72px] px-4 py-3">
        <FeedbackBar
          feedback={feedback}
          successLabel={successLabel}
          alreadyLabel={alreadyLabel}
          notApprovedLabel={notApprovedLabel}
          noAccessLabel={noAccessLabel}
        />
      </div>
    </div>
  );
}

function FeedbackBar({
  feedback,
  successLabel,
  alreadyLabel,
  notApprovedLabel,
  noAccessLabel,
}: {
  feedback: ScanFeedback;
  successLabel?: string;
  alreadyLabel?: string;
  notApprovedLabel?: string;
  noAccessLabel?: string;
}) {
  switch (feedback.type) {
    case "idle":
      return (
        <div className="flex items-center gap-2 text-white/50">
          <Camera className="size-5 shrink-0" />
          <span className="text-sm">Uruchamianie kamery…</span>
        </div>
      );
    case "scanning":
      return (
        <div className="flex items-center gap-2 text-white/70">
          <Camera className="size-5 shrink-0" />
          <span className="text-sm">Skieruj kamerę na kod QR uczestnika</span>
        </div>
      );
    case "success":
      return (
        <div className="flex items-center gap-2 rounded-lg bg-green-600 px-3 py-2 text-white">
          <CheckCircle2 className="size-5 shrink-0" />
          <span className="text-sm font-medium">{successLabel ?? "Zameldowano"}: {feedback.name}</span>
        </div>
      );
    case "already":
      return (
        <div className="flex items-center gap-2 rounded-lg bg-amber-500 px-3 py-2 text-white">
          <Info className="size-5 shrink-0" />
          <span className="text-sm font-medium">
            {alreadyLabel ?? "Już zameldowany"}: {feedback.name}
            {feedback.checkedInAt && (
              <> ({new Date(feedback.checkedInAt).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" })})</>
            )}
          </span>
        </div>
      );
    case "not_found":
      return (
        <div className="flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-white">
          <AlertCircle className="size-5 shrink-0" />
          <span className="text-sm font-medium">Nie znaleziono uczestnika</span>
        </div>
      );
    case "not_approved":
      return (
        <div className="flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-white">
          <AlertCircle className="size-5 shrink-0" />
          <span className="text-sm font-medium">{notApprovedLabel ?? "Uczestnik nie jest zatwierdzony"}</span>
        </div>
      );
    case "no_access":
      return (
        <div role="alert" className="flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-white">
          <AlertCircle className="size-5 shrink-0" />
          <span className="text-sm font-medium">
            {noAccessLabel ?? "Brak uprawnienia"}: {feedback.name}
          </span>
        </div>
      );
    case "link_inactive":
      return (
        <div role="alert" className="flex items-start gap-2 rounded-lg bg-red-600 px-3 py-2 text-white">
          <AlertCircle className="mt-0.5 size-5 shrink-0" />
          <span className="text-sm">
            <span className="font-semibold">{RECEPTION_LINK_INACTIVE_TITLE}.</span> {RECEPTION_LINK_INACTIVE_MESSAGE}
          </span>
        </div>
      );
    case "error":
      return (
        <div className="flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-white">
          <AlertCircle className="size-5 shrink-0" />
          <span className="text-sm font-medium">{QR_SCAN_ERROR_MESSAGE}</span>
        </div>
      );
    case "camera_error":
      return (
        <div className="flex items-center gap-2 rounded-lg bg-red-900 px-3 py-2 text-white">
          <AlertCircle className="size-5 shrink-0" />
          <span className="text-sm">{feedback.message}</span>
        </div>
      );
  }
}

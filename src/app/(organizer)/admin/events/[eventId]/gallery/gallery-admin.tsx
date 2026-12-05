"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, Check, ChevronLeft, ChevronRight, Copy, ExternalLink, Eye, EyeOff, Flag, HardDrive, ImageIcon, Images, Link2Off, Loader2, Maximize2, Settings2, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyList, FormCard, SectionIntro } from "@/components/admin-section";
import { Input } from "@/components/ui/input";
import { DateTimeField } from "@/components/ui/datetime-picker";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PhotoUploader } from "@/components/photo-uploader";
import { SignedImage } from "@/components/photo-viewer";
import { BUDGET_BLOCKED_MESSAGE, DEFAULT_GALLERY_INFO_TEXT, MAX_PHOTOS_PER_EVENT, formatBytes } from "@/lib/gallery-core";
import { cn } from "@/lib/utils";
import {
  createGalleryUploadLink,
  deleteGalleryPhotos,
  finalizeGalleryUpload,
  getGalleryPhotoPreview,
  resolveGalleryReport,
  revokeGalleryUploadLink,
  saveGallerySettingsAction,
  setGalleryPhotosHidden,
  setGalleryPublished,
  startGalleryUpload,
  type GalleryAdminState,
} from "./actions";

const idle: GalleryAdminState = { status: "idle" };

export type PhotoView = {
  id: string;
  thumbUrl: string | null;
  hidden: boolean;
  watermarked: boolean;
  source: string;
  /** Otwarte zgłoszenie — zdjęcie niewidoczne dla uczestników do decyzji organizatora. */
  reported: boolean;
};

export type ReportView = {
  id: string;
  photoId: string | null;
  kindLabel: string;
  message: string | null;
  reporterName: string;
  createdLabel: string;
  resolvedLabel: string;
  status: "pending" | "kept" | "removed";
  thumbUrl: string | null;
};

export type UsageView = {
  count: number;
  eventBytes: number;
  budgetUsedBytes: number;
  budgetBytes: number;
  warn: boolean;
  blocked: boolean;
};

function FormMessage({ state }: { state: GalleryAdminState }) {
  if (!state.message) return null;
  return (
    <p className={cn("text-sm", state.status === "error" ? "text-destructive" : "text-green-700 dark:text-green-400")}>
      {state.message}
    </p>
  );
}

// ── Zdjęcia ────────────────────────────────────────────────────────────────

export function GalleryPhotosPanel({
  eventId,
  photos,
  usage,
  reports,
}: {
  eventId: string;
  photos: PhotoView[];
  usage: UsageView;
  reports: { pending: ReportView[]; resolved: ReportView[] };
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();

  const limitReached = usage.count >= MAX_PHOTOS_PER_EVENT;
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const run = (fn: () => Promise<GalleryAdminState>, after?: () => void) =>
    startTransition(async () => {
      const res = await fn();
      if (res.status === "error") toast.error(res.message ?? "Coś poszło nie tak.");
      else after?.();
    });

  const budgetPct = Math.min(100, Math.round((usage.budgetUsedBytes / Math.max(1, usage.budgetBytes)) * 100));

  const openPreview = (photoId: string | null) => {
    const i = photoId ? photos.findIndex((p) => p.id === photoId) : -1;
    if (i >= 0) setPreviewIndex(i);
  };

  return (
    <div className="flex flex-col gap-6">
      {(reports.pending.length > 0 || reports.resolved.length > 0) && (
        <ReportsCard eventId={eventId} reports={reports} busy={isPending} onPreview={openPreview} run={run} />
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2 rounded-2xl border bg-card p-4 shadow-xs">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Images className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Zdjęcia w galerii</p>
              <p className="text-sm">
                <span className="text-lg font-semibold tabular-nums">
                  {usage.count} / {MAX_PHOTOS_PER_EVENT}
                </span>{" "}
                zdjęć · {formatBytes(usage.eventBytes)}
              </p>
            </div>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className={cn("h-full rounded-full", limitReached ? "bg-destructive" : "bg-primary")} style={{ width: `${Math.min(100, Math.round((usage.count / MAX_PHOTOS_PER_EVENT) * 100))}%` }} />
          </div>
        </div>
        <div className="flex flex-col gap-2 rounded-2xl border bg-card p-4 shadow-xs">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <HardDrive className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Miejsce na galerie (wszystkie wydarzenia)</p>
              <p className="text-sm">
                <span className="text-lg font-semibold tabular-nums">{formatBytes(usage.budgetUsedBytes)}</span> z{" "}
                {formatBytes(usage.budgetBytes)}
              </p>
            </div>
          </div>
          <div
            className="h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label="Miejsce na galerie"
            aria-valuenow={budgetPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={cn("h-full rounded-full", usage.blocked ? "bg-destructive" : usage.warn ? "bg-amber-500" : "bg-primary")}
              style={{ width: `${budgetPct}%` }}
            />
          </div>
        </div>
      </div>
      {usage.warn && !usage.blocked && (
        <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
          Zajęte ponad 80% miejsca na galerie. Usuń zbędne zdjęcia (np. z zakończonych wydarzeń), zanim miejsce się skończy.
        </p>
      )}
      {usage.blocked && (
        <p className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {BUDGET_BLOCKED_MESSAGE}
        </p>
      )}

      <FormCard title="Wgraj zdjęcia">
        <p className="-mt-1 text-xs text-muted-foreground">
          Zdjęcia są zmniejszane do 2560 px i zapisywane jako JPEG (z logo organizatora, jeśli znak wodny jest
          włączony). Oryginały nie są przechowywane.
        </p>
        <PhotoUploader
          start={(meta) => startGalleryUpload(eventId, meta)}
          finalize={(id) => finalizeGalleryUpload(eventId, id)}
          onUploaded={() => router.refresh()}
          disabled={limitReached || usage.blocked}
          disabledReason={limitReached ? `Osiągnięto limit ${MAX_PHOTOS_PER_EVENT} zdjęć.` : BUDGET_BLOCKED_MESSAGE}
        />
      </FormCard>

      {photos.length === 0 ? (
        <EmptyList
          icon={ImageIcon}
          title="Nie ma jeszcze zdjęć. Wgraj je powyżej albo utwórz link dla fotografa."
          text="Uczestnicy zobaczą galerię dopiero po jej opublikowaniu (zakładka Ustawienia)."
        />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-card/95 px-3 py-2 shadow-sm backdrop-blur">
            <span className="mr-1 text-sm font-medium">
              {selected.size > 0 ? `Zaznaczone: ${selected.size}` : `${photos.length} ${photos.length === 1 ? "zdjęcie" : "zdjęć"}`}
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelected(selected.size === photos.length ? new Set() : new Set(photos.map((p) => p.id)))}
            >
              {selected.size === photos.length ? "Odznacz wszystkie" : "Zaznacz wszystkie"}
            </Button>
            {selected.size > 0 && (
              <>
                <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
                <Button size="sm" variant="outline" disabled={isPending} onClick={() => run(() => setGalleryPhotosHidden(eventId, [...selected], true), () => setSelected(new Set()))}>
                  <EyeOff className="size-4" /> Ukryj
                </Button>
                <Button size="sm" variant="outline" disabled={isPending} onClick={() => run(() => setGalleryPhotosHidden(eventId, [...selected], false), () => setSelected(new Set()))}>
                  <Eye className="size-4" /> Pokaż
                </Button>
                <Button size="sm" variant="destructive" disabled={isPending} onClick={() => setConfirmIds([...selected])}>
                  <Trash2 className="size-4" /> Usuń
                </Button>
              </>
            )}
          </div>

          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((p) => {
              const isSelected = selected.has(p.id);
              return (
                <li
                  key={p.id}
                  className={cn(
                    "group relative overflow-hidden rounded-xl border bg-card shadow-xs transition-shadow hover:shadow-md",
                    isSelected && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => toggle(p.id)}
                    aria-pressed={isSelected}
                    aria-label={isSelected ? "Odznacz zdjęcie" : "Zaznacz zdjęcie"}
                    className="block aspect-[4/3] w-full bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    {p.thumbUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- podpisany, krótkotrwały adres prywatnego bucketu
                      <img src={p.thumbUrl} alt="" loading="lazy" className={cn("size-full object-cover", p.hidden && "opacity-40")} />
                    ) : (
                      <span className="flex size-full items-center justify-center text-xs text-muted-foreground">Brak podglądu</span>
                    )}
                  </button>
                  <div className="pointer-events-none absolute left-2 top-2 flex flex-wrap gap-1">
                    <span
                      className={cn(
                        "flex size-6 items-center justify-center rounded-full border-2 transition-opacity",
                        isSelected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-white/90 bg-black/20 text-transparent opacity-0 group-hover:opacity-100",
                      )}
                      aria-hidden="true"
                    >
                      <Check className="size-3.5" />
                    </span>
                    {p.hidden && <Badge variant="secondary">Ukryte</Badge>}
                    {p.reported && <Badge variant="destructive">Zgłoszone</Badge>}
                  </div>
                  <div className="flex items-center justify-between gap-1 border-t px-2.5 py-1">
                    <span className="truncate text-xs text-muted-foreground" title={p.source}>
                      {p.source}
                    </span>
                    <div className="flex shrink-0">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-7"
                        aria-label="Powiększ"
                        title="Powiększ (wersja dla uczestników)"
                        onClick={() => setPreviewIndex(photos.indexOf(p))}
                      >
                        <Maximize2 className="size-3.5" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-7"
                        disabled={isPending}
                        aria-label={p.hidden ? "Pokaż uczestnikom" : "Ukryj przed uczestnikami"}
                        title={p.hidden ? "Pokaż uczestnikom" : "Ukryj przed uczestnikami"}
                        onClick={() => run(() => setGalleryPhotosHidden(eventId, [p.id], !p.hidden))}
                      >
                        {p.hidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-7 text-destructive"
                        disabled={isPending}
                        aria-label="Usuń zdjęcie"
                        title="Usuń zdjęcie"
                        onClick={() => setConfirmIds([p.id])}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <PhotoPreviewDialog
        eventId={eventId}
        photos={photos}
        index={previewIndex}
        onIndexChange={setPreviewIndex}
      />

      <AlertDialog open={confirmIds !== null} onOpenChange={(o) => !o && setConfirmIds(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmIds && confirmIds.length > 1 ? `Usunąć ${confirmIds.length} zdjęć?` : "Usunąć zdjęcie?"}
            </AlertDialogTitle>
            <AlertDialogDescription>Usunięcia nie można cofnąć — pliki zostaną skasowane.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Anuluj</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const ids = confirmIds ?? [];
                setConfirmIds(null);
                run(() => deleteGalleryPhotos(eventId, ids), () => setSelected(new Set()));
              }}
            >
              Usuń
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** „Zgłoszenia (N)” — otwarte zgłoszenia z decyzją Zostaw / Usuń; rozpatrzone zwinięte. */
function ReportsCard({
  eventId,
  reports,
  busy,
  onPreview,
  run,
}: {
  eventId: string;
  reports: { pending: ReportView[]; resolved: ReportView[] };
  busy: boolean;
  onPreview: (photoId: string | null) => void;
  run: (fn: () => Promise<GalleryAdminState>, after?: () => void) => void;
}) {
  const [confirmRemove, setConfirmRemove] = useState<ReportView | null>(null);
  const decide = (r: ReportView, decision: "keep" | "remove") =>
    run(
      () => resolveGalleryReport(eventId, r.id, decision),
      () => toast.success(decision === "keep" ? "Zdjęcie zostaje w galerii." : "Zdjęcie usunięte."),
    );

  return (
    <div
      data-slot="card"
      className={cn(
        "flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-xs sm:p-5",
        reports.pending.length > 0 && "border-destructive/40 bg-destructive/[0.03]",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-xl",
            reports.pending.length > 0 ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground",
          )}
          aria-hidden="true"
        >
          <Flag className="size-4" />
        </span>
        <div>
          <h2 className="font-semibold">Zgłoszenia ({reports.pending.length})</h2>
          <p className="text-xs text-muted-foreground">
            Zgłoszone zdjęcie jest od razu ukryte przed uczestnikami. „Zostaw” przywraca je do galerii, „Usuń” kasuje
            zdjęcie na stałe.
          </p>
        </div>
      </div>
        {reports.pending.length === 0 && <p className="text-sm text-muted-foreground">Brak otwartych zgłoszeń.</p>}
        {reports.pending.map((r) => (
          <div key={r.id} className="flex flex-wrap items-start gap-3 rounded-xl border bg-card p-3 sm:flex-nowrap">
            <button
              type="button"
              onClick={() => onPreview(r.photoId)}
              className="block aspect-[4/3] w-24 shrink-0 overflow-hidden rounded-lg bg-muted sm:w-32"
              aria-label="Powiększ zgłoszone zdjęcie"
            >
              {r.thumbUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- podpisany, krótkotrwały adres prywatnego bucketu
                <img src={r.thumbUrl} alt="" className="size-full object-cover" />
              )}
            </button>
            <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
              <p className="font-medium">{r.kindLabel}</p>
              {r.message && <p className="whitespace-pre-line break-words text-muted-foreground">„{r.message}”</p>}
              <p className="text-xs text-muted-foreground">
                {r.reporterName} · {r.createdLabel}
              </p>
            </div>
            <div className="flex shrink-0 gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => decide(r, "keep")}>
                Zostaw
              </Button>
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => setConfirmRemove(r)}>
                <Trash2 className="size-4" /> Usuń
              </Button>
            </div>
          </div>
        ))}

        {reports.resolved.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Rozpatrzone ({reports.resolved.length})</summary>
            <ul className="mt-2 flex flex-col divide-y">
              {reports.resolved.map((r) => (
                <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <span>
                    {r.kindLabel} · <span className="text-muted-foreground">{r.reporterName}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {r.status === "kept" ? "Zostawione" : "Usunięte"} · {r.resolvedLabel}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}

      <AlertDialog open={confirmRemove !== null} onOpenChange={(o) => !o && setConfirmRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Usunąć zgłoszone zdjęcie?</AlertDialogTitle>
            <AlertDialogDescription>
              Zdjęcie i jego pliki zostaną skasowane. Zgłoszenie zostanie w historii jako rozpatrzone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Anuluj</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const r = confirmRemove;
                setConfirmRemove(null);
                if (r) decide(r, "remove");
              }}
            >
              Usuń
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * Podgląd powiększony wersji display — tej samej, którą zobaczą uczestnicy (ze znakiem wodnym,
 * jeśli był włączony przy wgrywaniu). Adres podpisany pobierany dopiero po otwarciu.
 */
function PhotoPreviewDialog({
  eventId,
  photos,
  index,
  onIndexChange,
}: {
  eventId: string;
  photos: PhotoView[];
  index: number | null;
  onIndexChange: (i: number | null) => void;
}) {
  const photo = index !== null ? photos[index] : undefined;
  const [urls, setUrls] = useState<Record<string, string | { error: string }>>({});
  const current = photo ? urls[photo.id] : undefined;

  // Pobranie adresu przy zmianie zdjęcia (wynik zapamiętany na czas otwartej strony).
  const photoId = photo?.id;
  const loaded = current !== undefined;
  useEffect(() => {
    if (!photoId || loaded) return;
    let cancelled = false;
    void getGalleryPhotoPreview(eventId, photoId).then((res) => {
      if (!cancelled) setUrls((prev) => ({ ...prev, [photoId]: res.ok ? res.url : { error: res.error } }));
    });
    return () => {
      cancelled = true;
    };
  }, [eventId, photoId, loaded]);

  const go = (delta: number) => {
    if (index === null || photos.length === 0) return;
    onIndexChange((index + delta + photos.length) % photos.length);
  };

  return (
    <Dialog open={!!photo} onOpenChange={(o) => !o && onIndexChange(null)}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] gap-3 p-3 sm:max-w-5xl"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") go(1);
          if (e.key === "ArrowLeft") go(-1);
        }}
      >
        <DialogTitle className="pr-8 text-base">
          Podgląd zdjęcia {index !== null ? `${index + 1} z ${photos.length}` : ""}
        </DialogTitle>
        <DialogDescription className="-mt-2 text-xs">
          Tak zdjęcie zobaczą uczestnicy.{" "}
          {photo?.watermarked ? "Ze znakiem wodnym (logo organizatora)." : "Bez znaku wodnego."}
          {photo?.hidden ? " Zdjęcie jest ukryte przed uczestnikami." : ""}
        </DialogDescription>
        <div className="relative flex min-h-[40vh] items-center justify-center overflow-hidden rounded-md bg-muted">
          {typeof current === "string" ? (
            <SignedImage key={current} src={current} className="max-h-[calc(100dvh-10rem)] w-auto max-w-full object-contain" />
          ) : current ? (
            <p className="p-6 text-sm text-destructive">{current.error}</p>
          ) : (
            <Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Wczytywanie" />
          )}
          {photos.length > 1 && (
            <>
              <Button
                size="icon"
                variant="secondary"
                className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full"
                aria-label="Poprzednie zdjęcie"
                onClick={() => go(-1)}
              >
                <ChevronLeft className="size-5" />
              </Button>
              <Button
                size="icon"
                variant="secondary"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full"
                aria-label="Następne zdjęcie"
                onClick={() => go(1)}
              >
                <ChevronRight className="size-5" />
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── Fotograf ───────────────────────────────────────────────────────────────

export type LinkView = {
  id: string;
  label: string;
  url: string;
  state: "active" | "revoked" | "expired";
  expiresLabel: string | null;
  maxPhotos: number | null;
  photoCount: number;
};

export function GalleryLinksPanel({ eventId, links }: { eventId: string; links: LinkView[] }) {
  const [formKey, setFormKey] = useState(0);
  // Po utworzeniu linku czyścimy formularz (nowy klucz = świeże pola).
  const [state, formAction, isPending] = useActionState(async (prev: GalleryAdminState, fd: FormData) => {
    const res = await createGalleryUploadLink(eventId, prev, fd);
    if (res.status === "success") setFormKey((k) => k + 1);
    return res;
  }, idle);

  const active = links.filter((l) => l.state === "active");
  const inactive = links.filter((l) => l.state !== "active");

  return (
    <div className="flex flex-col gap-4">
      <SectionIntro>
        Fotograf wgrywa zdjęcia przez link — bez zakładania konta i bez dostępu do galerii. Link możesz
        w każdej chwili unieważnić.
      </SectionIntro>
      <FormCard title="Nowy link dla fotografa">
        <form key={formKey} action={formAction} className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="gl-label">Nazwa fotografa</Label>
            <Input id="gl-label" name="label" required maxLength={100} placeholder="np. Anna Kowalska" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="gl-expires">Ważny do (opcjonalnie)</Label>
            <DateTimeField id="gl-expires" name="expires_at" placeholder="Bez terminu" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="gl-max">Limit zdjęć (opcjonalnie)</Label>
            <Input id="gl-max" name="max_photos" type="number" min={1} max={MAX_PHOTOS_PER_EVENT} inputMode="numeric" />
          </div>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <FormMessage state={state} />
            <Button type="submit" disabled={isPending} className="w-fit">
              Utwórz link
            </Button>
          </div>
        </form>
      </FormCard>

      {active.length === 0 && (
        <EmptyList
          icon={Camera}
          title="Brak aktywnych linków."
          text="Utwórz link i wyślij go fotografowi — wgra zdjęcia z telefonu albo komputera."
        />
      )}
      {active.length > 0 && (
        <ul className="flex flex-col gap-2">
          {active.map((l) => (
            <LinkRow key={l.id} eventId={eventId} link={l} />
          ))}
        </ul>
      )}

      {inactive.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Nieaktywne linki ({inactive.length})</summary>
          <ul className="mt-2 flex flex-col gap-1 text-muted-foreground">
            {inactive.map((l) => (
              <li key={l.id}>
                <span className="line-through">{l.label}</span> · {l.state === "revoked" ? "unieważniony" : "wygasł"} · zdjęć: {l.photoCount}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function LinkRow({ eventId, link }: { eventId: string; link: LinkView }) {
  const [isPending, startTransition] = useTransition();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Nie udało się skopiować — zaznacz link ręcznie.");
    }
  };

  return (
    <li className="flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-xs sm:flex-row sm:items-center sm:p-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden="true">
          <Camera className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{link.label}</span>
            <Badge variant="secondary">
              zdjęć: {link.photoCount}
              {link.maxPhotos ? ` / ${link.maxPhotos}` : ""}
            </Badge>
            {link.expiresLabel && <span className="text-xs text-muted-foreground">ważny do {link.expiresLabel}</span>}
          </div>
          <code className="truncate text-xs text-muted-foreground" title={link.url}>
            {link.url}
          </code>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-1.5">
        <Button size="sm" variant="outline" onClick={copy} className="max-sm:flex-1">
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copied ? "Skopiowano" : "Kopiuj"}
        </Button>
        <Button size="sm" variant="outline" asChild className="max-sm:flex-1">
          <a href={link.url} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-4" />
            Otwórz
          </a>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={isPending}
          className="text-muted-foreground hover:text-destructive"
          onClick={() => {
            if (window.confirm(`Unieważnić link „${link.label}”? Fotograf nie wgra już przez niego zdjęć.`)) {
              startTransition(async () => {
                const res = await revokeGalleryUploadLink(eventId, link.id);
                if (res.status === "error") toast.error(res.message ?? "Coś poszło nie tak.");
              });
            }
          }}
        >
          <Link2Off className="size-4" />
          Unieważnij
        </Button>
      </div>
    </li>
  );
}

// ── Ustawienia ─────────────────────────────────────────────────────────────

export function GallerySettingsPanel({
  eventId,
  settings,
  hasLogo,
}: {
  eventId: string;
  settings: { enabled: boolean; watermarkEnabled: boolean; infoText: string; publishedLabel: string | null };
  hasLogo: boolean;
}) {
  const [state, formAction, isPending] = useActionState(saveGallerySettingsAction.bind(null, eventId), idle);
  const [isPublishing, startPublish] = useTransition();

  const publish = (value: boolean) =>
    startPublish(async () => {
      const res = await setGalleryPublished(eventId, value);
      if (res.status === "error") toast.error(res.message ?? "Coś poszło nie tak.");
      else toast.success(res.message ?? "Zapisano.");
    });

  const published = !!settings.publishedLabel;
  return (
    <div className="flex flex-col gap-4">
      <div
        className={cn(
          "flex flex-col gap-4 rounded-2xl border p-4 shadow-xs sm:flex-row sm:items-center sm:p-5",
          published
            ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/20"
            : "bg-card",
        )}
      >
        <span
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-xl",
            published ? "bg-emerald-500 text-white" : "bg-muted text-muted-foreground",
          )}
          aria-hidden="true"
        >
          <Upload className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">Publikacja</h2>
            {published ? (
              <Badge variant="success">Opublikowana {settings.publishedLabel}</Badge>
            ) : (
              <Badge variant="secondary">Nieopublikowana</Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Galerię widzą tylko uczestnicy, którzy byli na wydarzeniu (mają zapisane wejście w recepcji). Do
            publikacji widzą komunikat „Galeria pojawi się wkrótce”.
          </p>
        </div>
        {published ? (
          <Button variant="outline" disabled={isPublishing} onClick={() => publish(false)} className="shrink-0 bg-card">
            Cofnij publikację
          </Button>
        ) : (
          <Button disabled={isPublishing} onClick={() => publish(true)} className="shrink-0">
            Opublikuj galerię
          </Button>
        )}
      </div>

      <FormCard title="Ustawienia galerii">
        <form action={formAction} className="flex flex-col gap-4">
          <div className="flex flex-col divide-y rounded-xl border">
            <div className="flex items-center justify-between gap-4 p-4">
              <div>
                <Label htmlFor="g-enabled" className="font-medium">Galeria dla uczestników</Label>
                <p className="text-sm text-muted-foreground">Pozycja „Zdjęcia” w panelu uczestnika.</p>
              </div>
              <Switch id="g-enabled" name="enabled" defaultChecked={settings.enabled} />
            </div>
            <div className="flex items-center justify-between gap-4 p-4">
              <div>
                <Label htmlFor="g-watermark" className="font-medium">Znak wodny (logo organizatora)</Label>
                <p className="text-sm text-muted-foreground">
                  {hasLogo
                    ? "Logo z zakładki Branding w prawym dolnym rogu zdjęcia."
                    : "Dodaj logo w Ustawieniach → Branding — bez logo zdjęcia są bez znaku."}{" "}
                  Zmiana dotyczy zdjęć wgranych od teraz — ustaw logo i znak wodny przed wydarzeniem.
                </p>
              </div>
              <Switch id="g-watermark" name="watermark_enabled" defaultChecked={settings.watermarkEnabled} />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="g-info">Informacja o zdjęciach dla uczestników</Label>
            <Textarea id="g-info" name="info_text" rows={4} maxLength={1000} defaultValue={settings.infoText} placeholder={DEFAULT_GALLERY_INFO_TEXT} />
            <p className="text-xs text-muted-foreground">Puste pole = tekst domyślny.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={isPending}>
              <Settings2 className="size-4" aria-hidden="true" />
              Zapisz ustawienia
            </Button>
            <FormMessage state={state} />
          </div>
        </form>
      </FormCard>
    </div>
  );
}

"use client";

import { SectionLivePreview, type PreviewEvent } from "./section-live-preview";
import type { EventSection } from "@/lib/event-sections";
import { useState, useTransition, useRef } from "react";
import { Palette, Upload } from "lucide-react";
import { Dialog, DialogActions, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  ALIGN_LABELS,
  BACKGROUND_LABELS,
  MENU_LABEL_MAX,
  EYEBROW_MAX,
  TITLE_MAX,
  WIDTH_LABELS,
  parseSectionStyle,
  type SectionAlign,
  type SectionBackground,
  type SectionWidth,
} from "@/lib/event-section-style";
import { removeSectionBackground, updateEventSectionStyle, uploadSectionBackground } from "./event-sections-actions";

const SWATCH: Record<SectionBackground, string> = {
  brak: "bg-background",
  szare: "bg-muted",
  kolor: "bg-primary/15",
  ciemne: "bg-[#10111A]",
  zdjecie: "bg-gradient-to-br from-slate-500 to-slate-900",
};

function Choice<T extends string>({
  legend,
  value,
  options,
  onChange,
  swatches,
}: {
  legend: string;
  value: T;
  options: Record<T, string>;
  onChange: (v: T) => void;
  swatches?: Record<T, string>;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(options) as T[]).map((key) => (
          <label
            key={key}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
              value === key ? "border-primary bg-primary/5 font-medium" : "hover:bg-muted/50",
            )}
          >
            <input type="radio" className="sr-only" name={legend} checked={value === key} onChange={() => onChange(key)} />
            {swatches && <span className={cn("size-4 rounded border", swatches[key])} aria-hidden="true" />}
            {options[key]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Wygląd sekcji dodatkowej: tło (ze zdjęciem), szerokość, wyrównanie, pozycja w menu strony. */
export function SectionStyleDialog({
  eventId,
  sectionKey,
  content,
  label,
  builtinMenuLabel,
  preview,
}: {
  eventId: string;
  /** id sekcji albo `builtin:{typ}` dla bloku stałego bez wiersza. */
  sectionKey: string;
  content: Record<string, unknown>;
  label: string;
  /** Blok stały: jest w menu zawsze (gdy ma treść), można mu tylko zmienić nazwę w menu. */
  builtinMenuLabel?: string;
  /** Sekcja dodatkowa: podgląd na żywo obok ustawień. */
  preview?: { event: PreviewEvent; type: EventSection["type"] };
}) {
  const builtin = builtinMenuLabel !== undefined;
  const initial = parseSectionStyle(content.style);
  const [open, setOpen] = useState(false);
  const [background, setBackground] = useState<SectionBackground>(initial.background);
  const [image, setImage] = useState<{ path: string; url?: string } | null>(
    initial.background_image ? { path: initial.background_image } : null,
  );
  const [width, setWidth] = useState<SectionWidth>(initial.width);
  const [align, setAlign] = useState<SectionAlign>(initial.align);
  const defaultMenuLabel = () =>
    builtin ? "" : typeof content.heading === "string" ? content.heading.slice(0, MENU_LABEL_MAX) : "";
  const [inMenu, setInMenu] = useState(!!initial.menu_label);
  const [menuLabel, setMenuLabel] = useState(initial.menu_label ?? defaultMenuLabel());
  const [eyebrow, setEyebrow] = useState(initial.eyebrow ?? "");
  const [title, setTitle] = useState(initial.title ?? "");
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

  // Okno zawsze startuje od zapisanego wyglądu (formularz nie jest przebudowywany po wgraniu zdjęcia,
  // żeby się nie zamykał).
  function openDialog() {
    const saved = parseSectionStyle(content.style);
    setBackground(saved.background);
    setImage(saved.background_image ? { path: saved.background_image } : null);
    setWidth(saved.width);
    setAlign(saved.align);
    setInMenu(!!saved.menu_label);
    setMenuLabel(saved.menu_label ?? defaultMenuLabel());
    setEyebrow(saved.eyebrow ?? "");
    setTitle(saved.title ?? "");
    setError(null);
    setOpen(true);
  }

  async function handleUpload(file: File) {
    setError(null);
    setUploading(true);
    const fd = new FormData();
    fd.set("image", file);
    try {
      const res = await uploadSectionBackground(eventId, sectionKey, fd);
      if (!res.ok || !res.storage_path) setError(res.error ?? "Nie udało się wgrać zdjęcia.");
      else {
        setImage({ path: res.storage_path, url: res.public_url });
        setBackground("zdjecie");
      }
    } catch {
      setError("Nie udało się wgrać zdjęcia. Spróbuj ponownie.");
    } finally {
      setUploading(false);
    }
  }

  function handleRemoveImage() {
    setError(null);
    startTransition(async () => {
      const res = await removeSectionBackground(eventId, sectionKey);
      if (!res.ok) return setError(res.error ?? "Nie udało się usunąć zdjęcia.");
      setImage(null);
      if (background === "zdjecie") setBackground("brak");
    });
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!builtin && inMenu && !menuLabel.trim()) return setError("Wpisz napis do menu albo odznacz „Pokaż w menu strony”.");
    startTransition(async () => {
      const res = await updateEventSectionStyle(eventId, sectionKey, {
        background,
        width,
        align,
        ...((builtin ? menuLabel.trim() : inMenu && menuLabel.trim()) ? { menu_label: menuLabel.trim() } : {}),
        ...(eyebrow.trim() ? { eyebrow: eyebrow.trim() } : {}),
        ...(builtin && title.trim() ? { title: title.trim() } : {}),
      });
      if (!res.ok) return setError(res.error ?? "Nie udało się zapisać.");
      setOpen(false);
    });
  }

  return (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={openDialog} aria-label={`Wygląd sekcji: ${label}`}>
        <Palette className="size-4" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className={preview ? "sm:max-w-xl lg:max-w-5xl" : "sm:max-w-xl"}>
          <DialogHeader>
            <DialogTitle>Wygląd sekcji: {label}</DialogTitle>
          </DialogHeader>
          <div className={preview ? "grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]" : undefined}>
          <form onSubmit={handleSave} className="flex flex-col gap-5">
            <Choice legend="Tło" value={background} options={BACKGROUND_LABELS} onChange={setBackground} swatches={SWATCH} />
            {background === "zdjecie" && (
              <div className="flex flex-col gap-2 rounded-lg border p-3">
                {image ? (
                  <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={image.url ?? `${supabaseUrl}/storage/v1/object/public/event-sections/${image.path}`}
                      alt=""
                      className="h-16 w-28 rounded object-cover"
                    />
                    <div className="flex flex-col gap-1">
                      <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                        <Upload className="mr-1 size-4" />
                        {uploading ? "Wgrywam…" : "Zmień zdjęcie"}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={handleRemoveImage} disabled={pending}>
                        Usuń zdjęcie
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => fileRef.current?.click()} disabled={uploading}>
                    <Upload className="mr-1 size-4" />
                    {uploading ? "Wgrywam…" : "Wgraj zdjęcie tła"}
                  </Button>
                )}
                <p className="text-xs text-muted-foreground">Zdjęcie jest przyciemnione, a tekst na nim jasny. JPG, PNG albo WebP do 4 MB.</p>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  aria-label="Zdjęcie tła"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUpload(f);
                    e.target.value = "";
                  }}
                />
              </div>
            )}
            <Choice legend="Szerokość" value={width} options={WIDTH_LABELS} onChange={setWidth} />
            <Choice legend="Wyrównanie tekstu" value={align} options={ALIGN_LABELS} onChange={setAlign} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`eyebrow-${sectionKey}`}>Nadtytuł (opcjonalnie)</Label>
              <Input
                id={`eyebrow-${sectionKey}`}
                value={eyebrow}
                maxLength={EYEBROW_MAX}
                onChange={(e) => setEyebrow(e.target.value)}
                placeholder="np. O wydarzeniu"
              />
              <p className="text-xs text-muted-foreground">Mały napis wersalikami nad nagłówkiem sekcji.</p>
            </div>
            {builtin && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`title-${sectionKey}`}>Nagłówek bloku (opcjonalnie)</Label>
                <Input
                  id={`title-${sectionKey}`}
                  value={title}
                  maxLength={TITLE_MAX}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`np. Program w przygotowaniu. *Szczegóły wkrótce.*`}
                />
                <p className="text-xs text-muted-foreground">
                  Puste = domyślny nagłówek. Słowo w *gwiazdkach* pokaże się kursywą w kolorze wydarzenia.
                </p>
              </div>
            )}
            {builtin ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`menu-${sectionKey}`}>Nazwa w menu strony (opcjonalnie)</Label>
                <Input
                  id={`menu-${sectionKey}`}
                  value={menuLabel}
                  maxLength={MENU_LABEL_MAX}
                  onChange={(e) => setMenuLabel(e.target.value)}
                  placeholder={builtinMenuLabel}
                />
                <p className="text-xs text-muted-foreground">Puste pole = domyślna nazwa „{builtinMenuLabel}”.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" className="size-4" checked={inMenu} onChange={(e) => setInMenu(e.target.checked)} />
                  Pokaż w menu strony
                </label>
                {inMenu && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`menu-${sectionKey}`}>Napis w menu</Label>
                    <Input
                      id={`menu-${sectionKey}`}
                      value={menuLabel}
                      maxLength={MENU_LABEL_MAX}
                      onChange={(e) => setMenuLabel(e.target.value)}
                      placeholder="np. Opinie"
                    />
                  </div>
                )}
              </div>
            )}
            <DialogActions showCancel={false}>
              {error && <p role="alert" className="text-sm text-destructive sm:mr-auto sm:self-center">{error}</p>}
              <Button variant="outline" type="button" onClick={() => setOpen(false)} disabled={pending}>
                Anuluj
              </Button>
              <Button type="submit" disabled={pending || uploading || (background === "zdjecie" && !image)}>
                {pending ? "Zapisuję…" : "Zapisz"}
              </Button>
            </DialogActions>
          </form>
          {preview && (
            <div className="hidden lg:sticky lg:top-0 lg:block">
              <SectionLivePreview
                event={preview.event}
                section={{ id: sectionKey, type: preview.type }}
                content={content}
                style={{
                  background,
                  ...(image ? { background_image: image.path } : {}),
                  width,
                  align,
                  ...(inMenu && menuLabel.trim() ? { menu_label: menuLabel.trim() } : {}),
                  ...(eyebrow.trim() ? { eyebrow: eyebrow.trim() } : {}),
                }}
              />
            </div>
          )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

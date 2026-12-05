"use client";

import { cloneElement, isValidElement, useId, useState, useTransition, useRef } from "react";
import { Plus, Trash2, Upload, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogActions,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type {
  EventSection,
  FaqItem,
  NoclegItem,
  HighlightItem,
  HighlightIcon,
  GaleriaImage,
  LiczbaItem,
  OpiniaItem,
  MiejsceItem,
  FaktItem,
} from "@/lib/event-sections";
import { FAKTY_MAX, HIGHLIGHT_ICONS, HIGHLIGHT_ICON_LABELS, SECTION_TYPE_LABELS, parseVideoUrl } from "@/lib/event-sections";
import {
  updateEventSectionContent,
  uploadGaleriaImage,
  removeGaleriaImage,
} from "./event-sections-actions";
import { BlokiForm } from "./bloki-form";
import { SectionDraftContext, useReportDraft } from "./section-draft";
import { SectionLivePreview, type PreviewEvent } from "./section-live-preview";

interface Props {
  eventId: string;
  section: EventSection;
  open: boolean;
  onClose: () => void;
  /** Bez danych wydarzenia okno działa jak dotąd, bez podglądu. */
  previewEvent?: PreviewEvent;
}

export function EventSectionForm({ eventId, section, open, onClose, previewEvent }: Props) {
  const [draft, setDraft] = useState<Record<string, unknown>>(section.content as Record<string, unknown>);
  const wide = section.type === "bloki";
  const title = (
    <DialogTitle>
      Edytuj sekcję
      {section.type in SECTION_TYPE_LABELS && `: ${SECTION_TYPE_LABELS[section.type as keyof typeof SECTION_TYPE_LABELS]}`}
    </DialogTitle>
  );
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className={wide ? "sm:max-w-4xl lg:max-w-5xl" : previewEvent ? "sm:max-w-2xl lg:max-w-6xl" : "sm:max-w-2xl"}>
        <DialogHeader>{title}</DialogHeader>
        <SectionDraftContext.Provider value={setDraft}>
          {previewEvent && wide ? (
            // Własny układ: edytor kolumn potrzebuje całej szerokości — podgląd nad nim.
            <div className="flex min-w-0 flex-col gap-5">
              <div className="hidden max-h-[42vh] min-w-0 overflow-y-auto lg:block">
                <SectionLivePreview
                  event={previewEvent}
                  section={section}
                  content={{ ...draft, style: (section.content as Record<string, unknown>).style }}
                />
              </div>
              <SectionFormBody eventId={eventId} section={section} onClose={onClose} />
            </div>
          ) : previewEvent ? (
            <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="min-w-0">
                <SectionFormBody eventId={eventId} section={section} onClose={onClose} />
              </div>
              <div className="hidden lg:sticky lg:top-0 lg:flex">
                <div className="w-full">
                  <SectionLivePreview
                    event={previewEvent}
                    section={section}
                    content={{ ...draft, style: (section.content as Record<string, unknown>).style }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <SectionFormBody eventId={eventId} section={section} onClose={onClose} />
          )}
        </SectionDraftContext.Provider>
      </DialogContent>
    </Dialog>
  );
}

function SectionFormBody({ eventId, section, onClose }: Omit<Props, "open">) {
  const type = section.type;
  const c = section.content as Record<string, unknown>;

  if (type === "opis") return <OpisForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "faq") return <FaqForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "cta") return <CtaForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "dojazd") return <DojazdForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "nocleg") return <NoclegForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "galeria") return <GaleriaForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "highlights") return <HighlightsForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "tekst_zdjecie") return <TekstZdjecieForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "wideo") return <WideoForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "odliczanie") return <OdliczanieForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "liczby") return <LiczbyForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "opinie") return <OpinieForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "logotypy") return <LogotypyForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "miejsca") return <MiejscaForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "fakty") return <FaktyForm eventId={eventId} section={section} content={c} onClose={onClose} />;
  if (type === "bloki") return <BlokiForm eventId={eventId} section={section} onClose={onClose} />;
  return null;
}

// ---- Shared helpers ----------------------------------------------------

function SaveFooter({ onClose, pending, error }: { onClose: () => void; pending: boolean; error: string | null }) {
  return (
    <DialogActions showCancel={false}>
      {error && <p role="alert" className="text-sm text-destructive sm:mr-auto sm:self-center">{error}</p>}
      <Button variant="outline" type="button" onClick={onClose} disabled={pending}>Anuluj</Button>
      <Button type="submit" disabled={pending}>{pending ? "Zapisuję…" : "Zapisz"}</Button>
    </DialogActions>
  );
}

/** Etykieta powiązana z polem (id nadawane polu), żeby czytniki ekranu i testy je znajdowały. */
function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {isValidElement<{ id?: string }>(children) ? cloneElement(children, { id }) : children}
    </div>
  );
}

// ---- Opis --------------------------------------------------------------

function OpisForm({ eventId, section, content, onClose }: { eventId: string; section: EventSection; content: Record<string, unknown>; onClose: () => void }) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [body, setBody] = useState((content.body as string) ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useReportDraft({ heading: heading || undefined, body });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, { heading: heading || undefined, body });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. O konferencji" />
      </FieldRow>
      <FieldRow label="Treść (Markdown)">
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} placeholder="Opis wydarzenia w formacie Markdown…" required />
      </FieldRow>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- FAQ ---------------------------------------------------------------

function FaqForm({ eventId, section, content, onClose }: { eventId: string; section: EventSection; content: Record<string, unknown>; onClose: () => void }) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [items, setItems] = useState<FaqItem[]>(Array.isArray(content.items) ? (content.items as FaqItem[]) : []);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function addItem() { setItems((prev) => [...prev, { q: "", a: "" }]); }
  function removeItem(i: number) { setItems((prev) => prev.filter((_, idx) => idx !== i)); }
  function updateItem(i: number, field: "q" | "a", value: string) {
    setItems((prev) => prev.map((it, idx) => idx === i ? { ...it, [field]: value } : it));
  }

  useReportDraft({ heading: heading || undefined, items });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, { heading: heading || undefined, items });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Często zadawane pytania" />
      </FieldRow>
      <div className="flex flex-col gap-3">
        {items.map((item, i) => (
          <div key={i} className="rounded-lg border p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">Pytanie {i + 1}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => removeItem(i)}>
                <Trash2 className="size-3.5" />
              </Button>
            </div>
            <Input value={item.q} onChange={(e) => updateItem(i, "q", e.target.value)} placeholder="Pytanie" required />
            <Textarea value={item.a} onChange={(e) => updateItem(i, "a", e.target.value)} rows={3} placeholder="Odpowiedź (możesz użyć Markdown)" required />
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={addItem} className="w-fit">
          <Plus className="size-4 mr-1" /> Dodaj pytanie
        </Button>
      </div>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- CTA ---------------------------------------------------------------

function CtaForm({ eventId, section, content, onClose }: { eventId: string; section: EventSection; content: Record<string, unknown>; onClose: () => void }) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [subtext, setSubtext] = useState((content.subtext as string) ?? "");
  const [buttonLabel, setButtonLabel] = useState((content.button_label as string) ?? "");
  const [buttonHref, setButtonHref] = useState((content.button_href as string) ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useReportDraft({
        heading, subtext: subtext || undefined, button_label: buttonLabel, button_href: buttonHref,
      });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, {
        heading, subtext: subtext || undefined, button_label: buttonLabel, button_href: buttonHref,
      });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Dołącz do nas!" required />
      </FieldRow>
      <FieldRow label="Podtytuł (opcjonalnie)">
        <Input value={subtext} onChange={(e) => setSubtext(e.target.value)} placeholder="np. Miejsca są ograniczone" />
      </FieldRow>
      <FieldRow label="Etykieta przycisku">
        <Input value={buttonLabel} onChange={(e) => setButtonLabel(e.target.value)} placeholder="np. Zarejestruj się" required />
      </FieldRow>
      <FieldRow label="Adres URL przycisku">
        <Input value={buttonHref} onChange={(e) => setButtonHref(e.target.value)} placeholder="https://… lub /e/slug/register" required />
      </FieldRow>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- Dojazd ------------------------------------------------------------

function DojazdForm({ eventId, section, content, onClose }: { eventId: string; section: EventSection; content: Record<string, unknown>; onClose: () => void }) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [address, setAddress] = useState((content.address as string) ?? "");
  const [directionsUrl, setDirectionsUrl] = useState((content.directions_url as string) ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useReportDraft({
        heading: heading || undefined, address, directions_url: directionsUrl || undefined,
      });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, {
        heading: heading || undefined, address, directions_url: directionsUrl || undefined,
      });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Jak do nas dojechać" />
      </FieldRow>
      <FieldRow label="Adres">
        <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="ul. Przykładowa 1, 00-000 Warszawa" required />
      </FieldRow>
      <FieldRow label="Link do trasy (opcjonalnie)">
        <Input value={directionsUrl} onChange={(e) => setDirectionsUrl(e.target.value)} placeholder="https://maps.google.com/…" />
      </FieldRow>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- Nocleg ------------------------------------------------------------

function NoclegForm({ eventId, section, content, onClose }: { eventId: string; section: EventSection; content: Record<string, unknown>; onClose: () => void }) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [items, setItems] = useState<NoclegItem[]>(Array.isArray(content.items) ? (content.items as NoclegItem[]) : []);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function addItem() { setItems((prev) => [...prev, { name: "", url: "", note: "", distance: "" }]); }
  function removeItem(i: number) { setItems((prev) => prev.filter((_, idx) => idx !== i)); }
  function updateItem(i: number, field: keyof NoclegItem, value: string) {
    setItems((prev) => prev.map((it, idx) => idx === i ? { ...it, [field]: value } : it));
  }

  useReportDraft({ heading: heading || undefined, items: items.map(({ name, url, note, distance }) => ({
      name, ...(url ? { url } : {}), ...(note ? { note } : {}), ...(distance ? { distance } : {}),
    })) });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleaned = items.map(({ name, url, note, distance }) => ({
      name, ...(url ? { url } : {}), ...(note ? { note } : {}), ...(distance ? { distance } : {}),
    }));
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, { heading: heading || undefined, items: cleaned });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Polecane noclegi" />
      </FieldRow>
      <div className="flex flex-col gap-3">
        {items.map((item, i) => (
          <div key={i} className="rounded-lg border p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Hotel/Nocleg {i + 1}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => removeItem(i)}><Trash2 className="size-3.5" /></Button>
            </div>
            <Input value={item.name} onChange={(e) => updateItem(i, "name", e.target.value)} placeholder="Nazwa hotelu" required />
            <Input value={item.url ?? ""} onChange={(e) => updateItem(i, "url", e.target.value)} placeholder="Strona WWW (opcjonalnie)" />
            <div className="flex gap-2">
              <Input value={item.distance ?? ""} onChange={(e) => updateItem(i, "distance", e.target.value)} placeholder="Odległość (np. 500m)" className="flex-1" />
              <Input value={item.note ?? ""} onChange={(e) => updateItem(i, "note", e.target.value)} placeholder="Notatka (opcjonalnie)" className="flex-1" />
            </div>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={addItem} className="w-fit">
          <Plus className="size-4 mr-1" /> Dodaj hotel
        </Button>
      </div>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- Galeria -----------------------------------------------------------

type GalleryImage = { storage_path: string; alt?: string; _publicUrl?: string };

function GaleriaForm({ eventId, section, content, onClose }: { eventId: string; section: EventSection; content: Record<string, unknown>; onClose: () => void }) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  // Lokalna lista: okno pracuje na migawce sekcji z chwili otwarcia, więc wgrane i usunięte
  // zdjęcia odświeżamy tutaj na podstawie wyniku akcji.
  const [images, setImages] = useState<GalleryImage[]>(
    Array.isArray(content.images) ? (content.images as GalleryImage[]) : [],
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useReportDraft({ ...content, heading: heading || undefined, images });

  function handleHeadingSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      // Listę zdjęć serwer bierze z bazy (updateEventSectionContent), tu wysyłamy tylko nagłówek.
      const result = await updateEventSectionContent(eventId, section.id, {
        ...(content),
        heading: heading || undefined,
      });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    const fd = new FormData();
    fd.set("image", file);
    try {
      const result = await uploadGaleriaImage(eventId, section.id, fd);
      if (!result.ok) setUploadError(result.error ?? "Błąd uploadu.");
      else if (result.storage_path) {
        const added: GalleryImage = { storage_path: result.storage_path, alt: "", _publicUrl: result.public_url };
        setImages((prev) => [...prev, added]);
      }
    } catch {
      setUploadError("Nie udało się wgrać zdjęcia. Spróbuj ponownie lub wybierz inny plik.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function handleRemove(storagePath: string) {
    setUploadError(null);
    startTransition(async () => {
      const result = await removeGaleriaImage(eventId, section.id, storagePath);
      if (!result.ok) { setUploadError(result.error ?? "Nie udało się usunąć zdjęcia."); return; }
      setImages((prev) => prev.filter((img) => img.storage_path !== storagePath));
    });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={handleHeadingSave} className="flex flex-col gap-4">
        <FieldRow label="Nagłówek (opcjonalnie)">
          <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Galeria" />
        </FieldRow>
        <SaveFooter onClose={onClose} pending={pending} error={error} />
      </form>

      <div className="border-t pt-4">
        <p className="text-sm font-medium mb-3">Zdjęcia ({images.length})</p>
        {images.length > 0 && (
          <div className="grid grid-cols-3 gap-2 mb-3">
            {images.map((img) => {
              const url = img._publicUrl ?? `${supabaseUrl}/storage/v1/object/public/event-sections/${img.storage_path}`;
              return (
                <div key={img.storage_path} className="relative group aspect-square">
                  <img src={url} alt={img.alt ?? ""} className="w-full h-full object-cover rounded-lg" loading="lazy" />
                  <button
                    type="button"
                    onClick={() => handleRemove(img.storage_path)}
                    disabled={pending}
                    className="absolute top-1 right-1 rounded-full bg-background/80 p-0.5 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label="Usuń zdjęcie"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
            <Upload className="size-4 mr-1" />{uploading ? "Wgrywam…" : "Dodaj zdjęcie"}
          </Button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleUpload} />
          {uploadError && <p className="text-xs text-destructive">{uploadError}</p>}
        </div>
      </div>
    </div>
  );
}

// ---- Highlights --------------------------------------------------------

function HighlightsForm({ eventId, section, content, onClose }: { eventId: string; section: EventSection; content: Record<string, unknown>; onClose: () => void }) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [items, setItems] = useState<HighlightItem[]>(Array.isArray(content.items) ? (content.items as HighlightItem[]) : []);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function addItem() { setItems((prev) => [...prev, { title: "", text: "", icon: undefined }]); }
  function removeItem(i: number) { setItems((prev) => prev.filter((_, idx) => idx !== i)); }
  function updateItem(i: number, field: keyof HighlightItem, value: string) {
    setItems((prev) => prev.map((it, idx) => idx === i ? { ...it, [field]: value || undefined } : it));
  }

  useReportDraft({ heading: heading || undefined, items: items.map(({ title, text, icon, badge }) => ({
      title, ...(text ? { text } : {}), ...(icon ? { icon } : {}), ...(badge?.trim() ? { badge: badge.trim() } : {}),
    })) });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleaned = items.map(({ title, text, icon, badge }) => ({
      title, ...(text ? { text } : {}), ...(icon ? { icon } : {}), ...(badge?.trim() ? { badge: badge.trim() } : {}),
    }));
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, { heading: heading || undefined, items: cleaned });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Dlaczego warto?" />
      </FieldRow>
      <div className="flex flex-col gap-3">
        {items.map((item, i) => (
          <div key={i} className="rounded-lg border p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Punkt {i + 1}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => removeItem(i)}><Trash2 className="size-3.5" /></Button>
            </div>
            <Input value={item.title} onChange={(e) => updateItem(i, "title", e.target.value)} placeholder="Tytuł punktu" required />
            <Input value={item.text ?? ""} onChange={(e) => updateItem(i, "text", e.target.value)} placeholder="Opis (opcjonalnie)" />
            <Input aria-label={`Etykieta punktu ${i + 1}`} value={item.badge ?? ""} onChange={(e) => updateItem(i, "badge", e.target.value)} maxLength={40} placeholder="Etykieta nad tytułem, np. Wkrótce (opcjonalnie)" />
            <div className="flex flex-col gap-1">
              <Label className="text-xs">Ikona (opcjonalnie)</Label>
              <select
                value={item.icon ?? ""}
                onChange={(e) => updateItem(i, "icon", e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
              >
                <option value="">— bez ikony —</option>
                {HIGHLIGHT_ICONS.map((icon) => (
                  <option key={icon} value={icon}>{HIGHLIGHT_ICON_LABELS[icon]}</option>
                ))}
              </select>
            </div>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={addItem} className="w-fit">
          <Plus className="size-4 mr-1" /> Dodaj punkt
        </Button>
      </div>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- Wspólne: zdjęcia sekcji (wgrywanie, usuwanie) -----------------------

type FormProps = { eventId: string; section: EventSection; content: Record<string, unknown>; onClose: () => void };
type LocalImage = GaleriaImage & { _publicUrl?: string };

function imageUrl(img: LocalImage): string {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  return img._publicUrl ?? `${supabaseUrl}/storage/v1/object/public/event-sections/${img.storage_path}`;
}

function useSectionImages(eventId: string, sectionId: string, initial: unknown, single: boolean) {
  const [images, setImages] = useState<LocalImage[]>(Array.isArray(initial) ? (initial as LocalImage[]) : []);
  const [uploading, setUploading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [removing, startRemove] = useTransition();

  async function upload(file: File) {
    setImageError(null);
    setUploading(true);
    const fd = new FormData();
    fd.set("image", file);
    try {
      const result = await uploadGaleriaImage(eventId, sectionId, fd);
      if (!result.ok || !result.storage_path) setImageError(result.error ?? "Nie udało się wgrać zdjęcia.");
      else {
        const added: LocalImage = { storage_path: result.storage_path, alt: "", _publicUrl: result.public_url };
        setImages((prev) => (single ? [{ ...added, alt: prev[0]?.alt ?? "" }] : [...prev, added]));
      }
    } catch {
      setImageError("Nie udało się wgrać zdjęcia. Spróbuj ponownie lub wybierz inny plik.");
    } finally {
      setUploading(false);
    }
  }

  function remove(storagePath: string) {
    setImageError(null);
    startRemove(async () => {
      const result = await removeGaleriaImage(eventId, sectionId, storagePath);
      if (!result.ok) { setImageError(result.error ?? "Nie udało się usunąć zdjęcia."); return; }
      setImages((prev) => prev.filter((img) => img.storage_path !== storagePath));
    });
  }

  return { images, setImages, upload, remove, uploading, removing, imageError };
}

function UploadButton({ label, uploading, onFile }: { label: string; uploading: boolean; onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => ref.current?.click()} disabled={uploading} className="w-fit">
        <Upload className="size-4 mr-1" />{uploading ? "Wgrywam…" : label}
      </Button>
      <input
        ref={ref}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </>
  );
}

const withoutLocal = (images: LocalImage[]) =>
  images.map(({ storage_path, alt, url }) => ({ storage_path, ...(alt ? { alt } : {}), ...(url ? { url } : {}) }));

// ---- Tekst ze zdjęciem ---------------------------------------------------

function TekstZdjecieForm({ eventId, section, content, onClose }: FormProps) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [body, setBody] = useState((content.body as string) ?? "");
  const [side, setSide] = useState<"left" | "right">(content.image_side === "left" ? "left" : "right");
  const img = useSectionImages(eventId, section.id, content.images, true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const current = img.images[0];

  useReportDraft({
        heading: heading || undefined, body, image_side: side, images: withoutLocal(img.images),
      });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, {
        heading: heading || undefined, body, image_side: side, images: withoutLocal(img.images),
      });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Dla kogo jest konferencja" />
      </FieldRow>
      <FieldRow label="Treść (Markdown)">
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={6} required />
      </FieldRow>
      <div className="flex flex-col gap-2">
        <Label>Zdjęcie</Label>
        {current ? (
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl(current)} alt="" className="h-24 w-36 rounded-lg object-cover" />
            <div className="flex flex-col gap-2">
              <UploadButton label="Zmień zdjęcie" uploading={img.uploading} onFile={img.upload} />
              <Button type="button" variant="ghost" size="sm" className="w-fit text-destructive" onClick={() => img.remove(current.storage_path)} disabled={img.removing}>
                Usuń zdjęcie
              </Button>
            </div>
          </div>
        ) : (
          <UploadButton label="Dodaj zdjęcie" uploading={img.uploading} onFile={img.upload} />
        )}
        {current && (
          <Input
            aria-label="Opis zdjęcia"
            value={current.alt ?? ""}
            onChange={(e) => img.setImages([{ ...current, alt: e.target.value }])}
            placeholder="Opis zdjęcia dla czytników ekranu (opcjonalnie)"
          />
        )}
        {img.imageError && <p role="alert" className="text-xs text-destructive">{img.imageError}</p>}
      </div>
      <FieldRow label="Zdjęcie na komputerze">
        <select
          value={side}
          onChange={(e) => setSide(e.target.value === "left" ? "left" : "right")}
          className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
        >
          <option value="right">po prawej stronie tekstu</option>
          <option value="left">po lewej stronie tekstu</option>
        </select>
      </FieldRow>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- Wideo ---------------------------------------------------------------

function WideoForm({ eventId, section, content, onClose }: FormProps) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [url, setUrl] = useState((content.url as string) ?? "");
  const [caption, setCaption] = useState((content.caption as string) ?? "");
  const [coverTitle, setCoverTitle] = useState((content.cover_title as string) ?? "");
  const [coverSubtitle, setCoverSubtitle] = useState((content.cover_subtitle as string) ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const parsed = url.trim() ? parseVideoUrl(url) : null;

  useReportDraft({
        heading: heading || undefined, url: url.trim(), caption: caption || undefined,
        cover_title: coverTitle.trim() || undefined, cover_subtitle: coverSubtitle.trim() || undefined,
      });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, {
        heading: heading || undefined, url: url.trim(), caption: caption || undefined,
        cover_title: coverTitle.trim() || undefined, cover_subtitle: coverSubtitle.trim() || undefined,
      });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Tak było rok temu" />
      </FieldRow>
      <FieldRow label="Link do filmu (YouTube albo Vimeo)">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" required />
      </FieldRow>
      {url.trim() && (
        <p className={`text-xs ${parsed ? "text-muted-foreground" : "text-destructive"}`}>
          {parsed
            ? `Rozpoznano film z ${parsed.provider === "youtube" ? "YouTube (odtwarzacz bez ciasteczek śledzących)" : "Vimeo"}.`
            : "Nie rozpoznaję tego linku. Skopiuj adres filmu z YouTube albo Vimeo."}
        </p>
      )}
      <FieldRow label="Podpis pod filmem (opcjonalnie)">
        <Input value={caption} onChange={(e) => setCaption(e.target.value)} />
      </FieldRow>
      <FieldRow label="Tytuł na filmie (opcjonalnie)">
        <Input value={coverTitle} onChange={(e) => setCoverTitle(e.target.value)} maxLength={80} placeholder="np. Film z edycji 2026" />
      </FieldRow>
      {coverTitle.trim() && (
        <FieldRow label="Podpis na filmie (opcjonalnie)">
          <Input value={coverSubtitle} onChange={(e) => setCoverSubtitle(e.target.value)} maxLength={120} placeholder="np. Zobacz, jak było rok temu" />
        </FieldRow>
      )}
      <p className="-mt-2 text-xs text-muted-foreground">Z tytułem film pokazuje się jako okładka z przyciskiem odtwarzania.</p>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- Odliczanie ----------------------------------------------------------

function OdliczanieForm({ eventId, section, content, onClose }: FormProps) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [text, setText] = useState((content.text as string) ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useReportDraft({ heading: heading || undefined, text: text || undefined });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, { heading: heading || undefined, text: text || undefined });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Odliczanie do początku wydarzenia (data z Ustawień). W trakcie wydarzenia pokazuje „Trwa teraz”, a po jego
        końcu znika ze strony.
      </p>
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Do startu zostało" />
      </FieldRow>
      <FieldRow label="Tekst pod odliczaniem (opcjonalnie)">
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="np. Nie zwlekaj z rejestracją" />
      </FieldRow>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- Liczby --------------------------------------------------------------

function LiczbyForm({ eventId, section, content, onClose }: FormProps) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [items, setItems] = useState<LiczbaItem[]>(
    Array.isArray(content.items) && content.items.length ? (content.items as LiczbaItem[]) : [{ value: "", label: "" }],
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const update = (i: number, field: keyof LiczbaItem, value: string) =>
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, [field]: value } : it)));

  useReportDraft({
        heading: heading || undefined,
        items: items.map((i) => ({ value: i.value.trim(), label: i.label.trim() })),
      });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, {
        heading: heading || undefined,
        items: items.map((i) => ({ value: i.value.trim(), label: i.label.trim() })),
      });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Wydarzenie w liczbach" />
      </FieldRow>
      <div className="flex flex-col gap-2">
        {items.map((item, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input aria-label={`Liczba ${i + 1}`} value={item.value} onChange={(e) => update(i, "value", e.target.value)} placeholder="300+" className="w-28" required />
            <Input aria-label={`Podpis ${i + 1}`} value={item.label} onChange={(e) => update(i, "label", e.target.value)} placeholder="uczestników" className="flex-1" required />
            <Button type="button" variant="ghost" size="sm" aria-label={`Usuń pozycję ${i + 1}`} onClick={() => setItems((p) => p.filter((_, idx) => idx !== i))}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
        {items.length < 8 && (
          <Button type="button" variant="outline" size="sm" onClick={() => setItems((p) => [...p, { value: "", label: "" }])} className="w-fit">
            <Plus className="size-4 mr-1" /> Dodaj liczbę
          </Button>
        )}
      </div>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- Najważniejsze informacje --------------------------------------------

function FaktyForm({ eventId, section, content, onClose }: FormProps) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [items, setItems] = useState<FaktItem[]>(
    Array.isArray(content.items) && content.items.length
      ? (content.items as FaktItem[])
      : [
          { label: "Termin", value: "" },
          { label: "Miejsce", value: "" },
        ],
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const update = (i: number, field: keyof FaktItem, value: string) =>
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, [field]: value } : it)));

  useReportDraft({
        heading: heading || undefined,
        items: items.map((i) => ({ label: i.label.trim(), value: i.value.trim() })),
      });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, {
        heading: heading || undefined,
        items: items.map((i) => ({ label: i.label.trim(), value: i.value.trim() })),
      });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="Zwykle bez nagłówka" />
      </FieldRow>
      <div className="flex flex-col gap-2">
        {items.map((item, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input aria-label={`Podpis ${i + 1}`} value={item.label} onChange={(e) => update(i, "label", e.target.value)} placeholder="Termin" className="w-36" maxLength={40} required />
            <Input aria-label={`Treść ${i + 1}`} value={item.value} onChange={(e) => update(i, "value", e.target.value)} placeholder="5 marca 2027" className="flex-1" maxLength={120} required />
            <Button type="button" variant="ghost" size="sm" aria-label={`Usuń pozycję ${i + 1}`} onClick={() => setItems((p) => p.filter((_, idx) => idx !== i))}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
        {items.length < FAKTY_MAX && (
          <Button type="button" variant="outline" size="sm" onClick={() => setItems((p) => [...p, { label: "", value: "" }])} className="w-fit">
            <Plus className="size-4 mr-1" /> Dodaj informację
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Np. Termin · Formuła · Liczba miejsc · Miejsce. Najwyżej {FAKTY_MAX}.</p>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- Opinie --------------------------------------------------------------

function OpinieForm({ eventId, section, content, onClose }: FormProps) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [items, setItems] = useState<OpiniaItem[]>(
    Array.isArray(content.items) && content.items.length ? (content.items as OpiniaItem[]) : [{ quote: "", author: "", role: "" }],
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const update = (i: number, field: keyof OpiniaItem, value: string) =>
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, [field]: value } : it)));

  useReportDraft({
        heading: heading || undefined,
        items: items.map(({ quote, author, role }) => ({ quote: quote.trim(), author: author.trim(), ...(role?.trim() ? { role: role.trim() } : {}) })),
      });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, {
        heading: heading || undefined,
        items: items.map(({ quote, author, role }) => ({ quote: quote.trim(), author: author.trim(), ...(role?.trim() ? { role: role.trim() } : {}) })),
      });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Co mówią uczestnicy" />
      </FieldRow>
      <div className="flex flex-col gap-3">
        {items.map((item, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-lg border p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Opinia {i + 1}</span>
              <Button type="button" variant="ghost" size="sm" aria-label={`Usuń opinię ${i + 1}`} onClick={() => setItems((p) => p.filter((_, idx) => idx !== i))}>
                <Trash2 className="size-3.5" />
              </Button>
            </div>
            <Textarea aria-label={`Treść opinii ${i + 1}`} value={item.quote} onChange={(e) => update(i, "quote", e.target.value)} rows={3} placeholder="Treść opinii" required />
            <div className="flex gap-2">
              <Input aria-label={`Autor opinii ${i + 1}`} value={item.author} onChange={(e) => update(i, "author", e.target.value)} placeholder="Imię i nazwisko" className="flex-1" required />
              <Input aria-label={`Rola autora ${i + 1}`} value={item.role ?? ""} onChange={(e) => update(i, "role", e.target.value)} placeholder="Stanowisko, firma (opcjonalnie)" className="flex-1" />
            </div>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setItems((p) => [...p, { quote: "", author: "", role: "" }])} className="w-fit">
          <Plus className="size-4 mr-1" /> Dodaj opinię
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Publikuj opinie tylko za zgodą ich autorów.</p>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- Logotypy ------------------------------------------------------------

function LogotypyForm({ eventId, section, content, onClose }: FormProps) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const img = useSectionImages(eventId, section.id, content.images, false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const update = (path: string, field: "alt" | "url", value: string) =>
    img.setImages((prev) => prev.map((it) => (it.storage_path === path ? { ...it, [field]: value } : it)));

  useReportDraft({
        heading: heading || undefined, images: withoutLocal(img.images),
      });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, {
        heading: heading || undefined, images: withoutLocal(img.images),
      });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Patroni medialni" />
      </FieldRow>
      <div className="flex flex-col gap-3">
        {img.images.map((logo, i) => (
          <div key={logo.storage_path} className="flex items-start gap-3 rounded-lg border p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl(logo)} alt="" className="h-14 w-20 shrink-0 rounded bg-white object-contain p-1" />
            <div className="flex flex-1 flex-col gap-2">
              <Input aria-label={`Nazwa logo ${i + 1}`} value={logo.alt ?? ""} onChange={(e) => update(logo.storage_path, "alt", e.target.value)} placeholder="Nazwa (podpis pod logo)" />
              <Input aria-label={`Link logo ${i + 1}`} value={logo.url ?? ""} onChange={(e) => update(logo.storage_path, "url", e.target.value)} placeholder="https://… (opcjonalnie)" />
            </div>
            <Button type="button" variant="ghost" size="sm" aria-label={`Usuń logo ${i + 1}`} onClick={() => img.remove(logo.storage_path)} disabled={img.removing}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
        <UploadButton label="Dodaj logo" uploading={img.uploading} onFile={img.upload} />
        {img.imageError && <p role="alert" className="text-xs text-destructive">{img.imageError}</p>}
        <p className="text-xs text-muted-foreground">Najlepiej PNG z przezroczystym tłem. Partnerzy z panelu „Partnerzy” mają osobny blok.</p>
      </div>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

// ---- Miejsca -------------------------------------------------------------

function MiejscaForm({ eventId, section, content, onClose }: FormProps) {
  const [heading, setHeading] = useState((content.heading as string) ?? "");
  const [items, setItems] = useState<MiejsceItem[]>(
    Array.isArray(content.items) && content.items.length ? (content.items as MiejsceItem[]) : [{ name: "", address: "", note: "", url: "" }],
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const update = (i: number, field: keyof MiejsceItem, value: string) =>
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, [field]: value } : it)));

  useReportDraft({
        heading: heading || undefined,
        items: items.map(({ name, address, note, url }) => ({
          name: name.trim(), address: address.trim(),
          ...(note?.trim() ? { note: note.trim() } : {}), ...(url?.trim() ? { url: url.trim() } : {}),
        })),
      });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, {
        heading: heading || undefined,
        items: items.map(({ name, address, note, url }) => ({
          name: name.trim(), address: address.trim(),
          ...(note?.trim() ? { note: note.trim() } : {}), ...(url?.trim() ? { url: url.trim() } : {}),
        })),
      });
      if (!result.ok) { setError(result.error ?? "Błąd."); return; }
      onClose();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldRow label="Nagłówek (opcjonalnie)">
        <Input value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Gdzie się spotykamy" />
      </FieldRow>
      <div className="flex flex-col gap-3">
        {items.map((item, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-lg border p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">Miejsce {i + 1}</span>
              <Button type="button" variant="ghost" size="sm" aria-label={`Usuń miejsce ${i + 1}`} onClick={() => setItems((p) => p.filter((_, idx) => idx !== i))}>
                <Trash2 className="size-3.5" />
              </Button>
            </div>
            <Input aria-label={`Nazwa miejsca ${i + 1}`} value={item.name} onChange={(e) => update(i, "name", e.target.value)} placeholder="np. Konferencja — EC1" required />
            <Input aria-label={`Adres miejsca ${i + 1}`} value={item.address} onChange={(e) => update(i, "address", e.target.value)} placeholder="ul. Targowa 1/3, Łódź" required />
            <div className="flex gap-2">
              <Input aria-label={`Opis miejsca ${i + 1}`} value={item.note ?? ""} onChange={(e) => update(i, "note", e.target.value)} placeholder="np. dzień 1, 9:00–17:00" className="flex-1" />
              <Input aria-label={`Link do mapy ${i + 1}`} value={item.url ?? ""} onChange={(e) => update(i, "url", e.target.value)} placeholder="Link do mapy (opcjonalnie)" className="flex-1" />
            </div>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setItems((p) => [...p, { name: "", address: "", note: "", url: "" }])} className="w-fit">
          <Plus className="size-4 mr-1" /> Dodaj miejsce
        </Button>
      </div>
      <SaveFooter onClose={onClose} pending={pending} error={error} />
    </form>
  );
}

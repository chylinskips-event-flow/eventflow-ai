"use client";

import { useId, useRef, useState, useTransition } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Heading,
  ListChecks,
  MapPin,
  Quote,
  Image as ImageIcon,
  MousePointerClick,
  MoveVertical,
  Pilcrow,
  Trash2,
  Upload,
  Tag,
  Video,
} from "lucide-react";
import { DialogActions } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { EventSection } from "@/lib/event-sections";
import { HIGHLIGHT_ICONS, HIGHLIGHT_ICON_LABELS, parseVideoUrl } from "@/lib/event-sections";
import {
  BLOCK_KINDS,
  BLOCK_LABELS,
  LAYOUTS,
  LAYOUT_COLUMNS,
  LAYOUT_LABELS,
  MAX_BLOCKS,
  MAX_BLOCK_IMAGES,
  LIST_MAX_ITEMS,
  isLayout,
  listItems,
  newBlock,
  parseBlokiContent,
  reshapeColumns,
  type Block,
  type BlockKind,
  type ColumnsLayout,
} from "@/lib/section-blocks";
import { updateEventSectionContent, uploadGaleriaImage } from "./event-sections-actions";
import { useReportDraft } from "./section-draft";

type Item = { id: number; block: Block };
type PoolImage = { storage_path: string; alt?: string; _publicUrl?: string };

const KIND_ICONS: Record<BlockKind, typeof Heading> = {
  znaczek: Tag,
  naglowek: Heading,
  tekst: Pilcrow,
  przycisk: MousePointerClick,
  obraz: ImageIcon,
  wideo: Video,
  cytat: Quote,
  lista: ListChecks,
  mapa: MapPin,
  odstep: MoveVertical,
};

const dndId = (id: number) => `b${id}`;
const COL_PREFIX = "col";

const selectClass = "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm";

let nextId = 1;
const wrap = (block: Block): Item => ({ id: nextId++, block });

function columnName(index: number, count: number): string {
  if (count === 1) return "Kolumna";
  if (count === 2) return index === 0 ? "Lewa kolumna" : "Prawa kolumna";
  return ["Lewa kolumna", "Środkowa kolumna", "Prawa kolumna"][index];
}

/** Edytor sekcji „Własny układ”: układ kolumn i bloki w każdej z nich. */
export function BlokiForm({ eventId, section, onClose }: { eventId: string; section: EventSection; onClose: () => void }) {
  const initial = parseBlokiContent(section.content as Record<string, unknown>);
  const [heading, setHeading] = useState(initial.heading ?? "");
  const [layout, setLayout] = useState<ColumnsLayout>(initial.layout);
  const [columns, setColumns] = useState<Item[][]>(() => initial.columns.map((col) => col.map(wrap)));
  const [pool, setPool] = useState<PoolImage[]>(initial.images);
  const [uploadingId, setUploadingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const total = columns.reduce((n, c) => n + c.length, 0);
  const count = LAYOUT_COLUMNS[layout];

  function changeLayout(value: string) {
    if (!isLayout(value)) return;
    setLayout(value);
    setColumns((cols) => {
      const byBlock = new Map(cols.flat().map((it) => [it.block, it.id]));
      return reshapeColumns(cols.map((c) => c.map((it) => it.block)), value).map((c) =>
        c.map((block) => ({ id: byBlock.get(block) ?? nextId++, block })),
      );
    });
  }

  const update = (ci: number, id: number, patch: Partial<Block>) =>
    setColumns((cols) =>
      cols.map((c, i) => (i === ci ? c.map((it) => (it.id === id ? { ...it, block: { ...it.block, ...patch } as Block } : it)) : c)),
    );

  const add = (ci: number, kind: BlockKind) =>
    setColumns((cols) => cols.map((c, i) => (i === ci ? [...c, wrap(newBlock(kind))] : c)));

  const remove = (ci: number, id: number) =>
    setColumns((cols) => cols.map((c, i) => (i === ci ? c.filter((it) => it.id !== id) : c)));

  function move(ci: number, id: number, delta: -1 | 1) {
    setColumns((cols) =>
      cols.map((c, i) => {
        if (i !== ci) return c;
        const at = c.findIndex((it) => it.id === id);
        const to = at + delta;
        if (at < 0 || to < 0 || to >= c.length) return c;
        const next = [...c];
        [next[at], next[to]] = [next[to], next[at]];
        return next;
      }),
    );
  }

  function moveToColumn(from: number, id: number, to: number) {
    setColumns((cols) => {
      const item = cols[from]?.find((it) => it.id === id);
      if (!item || from === to) return cols;
      return cols.map((c, i) => (i === from ? c.filter((it) => it.id !== id) : i === to ? [...c, item] : c));
    });
  }

  // Przeciąganie myszą/palcem (uchwyt przy bloku) i klawiaturą: w kolumnie i między kolumnami.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const containerOf = (cols: Item[][], id: string): number => {
    if (id.startsWith(COL_PREFIX)) return Number(id.slice(COL_PREFIX.length));
    return cols.findIndex((c) => c.some((it) => dndId(it.id) === id));
  };

  // W trakcie ruchu tylko podświetlamy kolumnę docelową; blok przenosimy raz, po upuszczeniu
  // (przenoszenie w locie między kolumnami potrafi przeskakiwać tam i z powrotem).
  const [overCol, setOverCol] = useState<number | null>(null);

  function handleDragOver({ over }: DragOverEvent) {
    setOverCol(over ? containerOf(columns, String(over.id)) : null);
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    setOverCol(null);
    if (!over || active.id === over.id) return;
    setColumns((cols) => {
      const from = containerOf(cols, String(active.id));
      const to = containerOf(cols, String(over.id));
      if (from < 0 || to < 0) return cols;
      const a = cols[from].findIndex((it) => dndId(it.id) === active.id);
      if (a < 0) return cols;
      const overIndex = cols[to].findIndex((it) => dndId(it.id) === over.id);
      if (from === to) return overIndex < 0 ? cols : cols.map((c, i) => (i === from ? arrayMove(c, a, overIndex) : c));
      const item = cols[from][a];
      const at = overIndex < 0 ? cols[to].length : overIndex;
      return cols.map((c, i) =>
        i === from ? c.filter((it) => it !== item) : i === to ? [...c.slice(0, at), item, ...c.slice(at)] : c,
      );
    });
  }

  async function uploadFor(ci: number, id: number, file: File) {
    setError(null);
    setUploadingId(id);
    const fd = new FormData();
    fd.set("image", file);
    try {
      const result = await uploadGaleriaImage(eventId, section.id, fd);
      if (!result.ok || !result.storage_path) {
        setError(result.error ?? "Nie udało się wgrać zdjęcia.");
        return;
      }
      setPool((p) => [...p, { storage_path: result.storage_path!, _publicUrl: result.public_url }]);
      update(ci, id, { storage_path: result.storage_path });
    } catch {
      setError("Nie udało się wgrać zdjęcia. Spróbuj ponownie lub wybierz inny plik.");
    } finally {
      setUploadingId(null);
    }
  }

  useReportDraft({
    heading: heading.trim() || undefined,
    layout,
    columns: columns.map((c) => c.map((it) => it.block)),
    images: pool.map(({ storage_path, alt }) => ({ storage_path, ...(alt ? { alt } : {}) })),
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await updateEventSectionContent(eventId, section.id, {
        heading: heading.trim() || undefined,
        layout,
        columns: columns.map((c) => c.map((it) => it.block)),
        images: pool.map(({ storage_path, alt }) => ({ storage_path, ...(alt ? { alt } : {}) })),
      });
      if (!result.ok) {
        setError(result.error ?? "Błąd.");
        return;
      }
      onClose();
    });
  }

  const imagesFull = pool.length >= MAX_BLOCK_IMAGES;
  const previewUrl = (path: string) => {
    const local = pool.find((p) => p.storage_path === path)?._publicUrl;
    return local ?? `${process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""}/storage/v1/object/public/event-sections/${path}`;
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nagłówek sekcji (opcjonalnie)">
          {(id) => <Input id={id} value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="np. Dla kogo jest konferencja" />}
        </Field>
        <Field label="Układ kolumn">
          {(id) => (
            <select id={id} value={layout} onChange={(e) => changeLayout(e.target.value)} className={selectClass}>
              {LAYOUTS.map((l) => (
                <option key={l} value={l}>
                  {LAYOUT_LABELS[l]}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">
        Bloki przeciągasz za uchwyt ⋮⋮ w obrębie kolumny i między kolumnami. Na telefonie kolumny układają się jedna pod drugą. Słowo w nagłówku w *gwiazdkach* pokaże się kursywą w kolorze
        wydarzenia. Tło, szerokość, wyrównanie i nadtytuł zmienisz przyciskiem „Wygląd”.
      </p>

      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragOver={handleDragOver} onDragEnd={handleDragEnd} onDragCancel={() => setOverCol(null)}>
      <div className={count > 1 ? "grid gap-4 lg:grid-cols-2" : "grid gap-4"}>
        {columns.map((col, ci) => (
          <fieldset key={ci} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-muted/30 p-3">
            <legend className="px-1 text-sm font-medium">{columnName(ci, count)}</legend>
            <SortableContext id={`${COL_PREFIX}${ci}`} items={col.map((it) => dndId(it.id))} strategy={verticalListSortingStrategy}>
            <DropArea id={`${COL_PREFIX}${ci}`} highlight={overCol === ci}>
            {col.length === 0 && <p className="text-xs text-muted-foreground">Pusta kolumna. Dodaj blok poniżej albo przeciągnij go tutaj.</p>}
            {col.map((it, bi) => (
              <SortableBlock key={it.id} id={dndId(it.id)} label={`${BLOCK_LABELS[it.block.kind].toLowerCase()} ${bi + 1}`}>
              {(handle) => (
              <BlockEditor
                handle={handle}
                block={it.block}
                index={bi}
                last={bi === col.length - 1}
                column={ci}
                columnCount={count}
                uploading={uploadingId === it.id}
                canUpload={!imagesFull || !!(it.block.kind === "obraz" && it.block.storage_path)}
                previewUrl={previewUrl}
                onChange={(patch) => update(ci, it.id, patch)}
                onMove={(d) => move(ci, it.id, d)}
                onMoveColumn={(to) => moveToColumn(ci, it.id, to)}
                onRemove={() => remove(ci, it.id)}
                onUpload={(f) => uploadFor(ci, it.id, f)}
              />
              )}
              </SortableBlock>
            ))}
            </DropArea>
            </SortableContext>
            <div className="flex flex-wrap gap-1.5 border-t pt-3" role="group" aria-label={`Dodaj blok: ${columnName(ci, count).toLowerCase()}`}>
              {BLOCK_KINDS.map((kind) => {
                const Icon = KIND_ICONS[kind];
                return (
                  <Button
                    key={kind}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => add(ci, kind)}
                    disabled={total >= MAX_BLOCKS || (kind === "obraz" && imagesFull)}
                  >
                    <Icon className="size-3.5" />
                    {BLOCK_LABELS[kind]}
                  </Button>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
      </DndContext>
      <p className="text-xs text-muted-foreground">
        Bloki: {total}/{MAX_BLOCKS} · zdjęcia: {pool.length}/{MAX_BLOCK_IMAGES}. Puste bloki nie pokazują się na stronie.
      </p>

      <DialogActions showCancel={false}>
        {error && (
          <p role="alert" className="text-sm text-destructive sm:mr-auto sm:self-center">
            {error}
          </p>
        )}
        <Button variant="outline" type="button" onClick={onClose} disabled={pending}>
          Anuluj
        </Button>
        <Button type="submit" disabled={pending || uploadingId !== null}>
          {pending ? "Zapisuję…" : "Zapisz"}
        </Button>
      </DialogActions>
    </form>
  );
}

/** Pole kolumny przyjmujące bloki (także pusta kolumna). */
function DropArea({ id, highlight, children }: { id: string; highlight: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      data-drop-target={highlight || isOver ? "" : undefined}
      className={`flex min-h-14 flex-col gap-3 rounded-lg transition-colors ${highlight || isOver ? "bg-primary/5 outline-2 outline-dashed outline-primary/40" : ""}`}
    >
      {children}
    </div>
  );
}

/** Blok, który można przeciągnąć za uchwyt (uchwyt trafia do nagłówka bloku). */
function SortableBlock({ id, label, children }: { id: string; label: string; children: (handle: React.ReactNode) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      aria-label={`Przeciągnij blok: ${label}`}
      className="-ml-1 flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing"
    >
      <GripVertical className="size-4" aria-hidden />
    </button>
  );
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={isDragging ? "relative z-10 opacity-80 shadow-lg" : undefined}
    >
      {children(handle)}
    </div>
  );
}

function Field({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
    </div>
  );
}

function BlockEditor({
  handle,
  block,
  index,
  last,
  column,
  columnCount,
  uploading,
  canUpload,
  previewUrl,
  onChange,
  onMove,
  onMoveColumn,
  onRemove,
  onUpload,
}: {
  handle: React.ReactNode;
  block: Block;
  index: number;
  last: boolean;
  column: number;
  columnCount: number;
  uploading: boolean;
  canUpload: boolean;
  previewUrl: (path: string) => string;
  onChange: (patch: Partial<Block>) => void;
  onMove: (delta: -1 | 1) => void;
  onMoveColumn: (to: number) => void;
  onRemove: () => void;
  onUpload: (file: File) => void;
}) {
  const Icon = KIND_ICONS[block.kind];
  const label = BLOCK_LABELS[block.kind];
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border bg-background p-3" data-block-kind={block.kind}>
      <div className="flex items-center gap-1">
        {handle}
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="mr-auto text-sm font-medium">{label}</span>
        {columnCount > 1 && (
          <select
            aria-label={`Kolumna bloku: ${label.toLowerCase()} ${index + 1}`}
            value={column}
            onChange={(e) => onMoveColumn(Number(e.target.value))}
            className="h-8 rounded-md border border-input bg-transparent px-2 text-xs"
          >
            {Array.from({ length: columnCount }, (_, i) => (
              <option key={i} value={i}>
                {columnName(i, columnCount)}
              </option>
            ))}
          </select>
        )}
        <Button type="button" variant="ghost" size="icon" className="size-8" onClick={() => onMove(-1)} disabled={index === 0} aria-label="Przesuń wyżej">
          <ArrowUp className="size-4" />
        </Button>
        <Button type="button" variant="ghost" size="icon" className="size-8" onClick={() => onMove(1)} disabled={last} aria-label="Przesuń niżej">
          <ArrowDown className="size-4" />
        </Button>
        <Button type="button" variant="ghost" size="icon" className="size-8 text-destructive" onClick={onRemove} aria-label={`Usuń blok: ${label.toLowerCase()}`}>
          <Trash2 className="size-4" />
        </Button>
      </div>

      {block.kind === "znaczek" && (
        <Input aria-label="Napis na znaczku" value={block.text} onChange={(e) => onChange({ text: e.target.value })} maxLength={50} placeholder="np. Wyłącznie na zaproszenie" />
      )}

      {block.kind === "naglowek" && (
        <div className="grid gap-2 sm:grid-cols-[1fr_8rem]">
          <Input aria-label="Treść nagłówka" value={block.text} onChange={(e) => onChange({ text: e.target.value })} maxLength={200} placeholder="np. Zatrzymaj się. *Poczuj.*" />
          <select aria-label="Rozmiar nagłówka" value={block.size ?? "sredni"} onChange={(e) => onChange({ size: e.target.value === "duzy" ? "duzy" : "sredni" })} className={selectClass}>
            <option value="sredni">Średni</option>
            <option value="duzy">Duży</option>
          </select>
        </div>
      )}

      {block.kind === "tekst" && (
        <Textarea aria-label="Treść (Markdown)" value={block.text} onChange={(e) => onChange({ text: e.target.value })} rows={4} placeholder="Tekst akapitu. **Pogrubienie**, listy i linki w Markdown." />
      )}

      {block.kind === "przycisk" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Input aria-label="Napis na przycisku" value={block.label} onChange={(e) => onChange({ label: e.target.value })} maxLength={60} placeholder="np. Kup bilet" />
          <Input aria-label="Adres przycisku" value={block.href} onChange={(e) => onChange({ href: e.target.value })} placeholder="https://…, /ścieżka albo #register" />
          <select aria-label="Wygląd przycisku" value={block.variant ?? "glowny"} onChange={(e) => onChange({ variant: e.target.value === "obrys" ? "obrys" : "glowny" })} className={selectClass}>
            <option value="glowny">Wypełniony</option>
            <option value="obrys">Obrys</option>
          </select>
        </div>
      )}

      {block.kind === "obraz" && (
        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-3">
            {block.storage_path ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previewUrl(block.storage_path)} alt="" className="h-20 w-28 rounded-md object-cover" />
            ) : (
              <div className="flex h-20 w-28 items-center justify-center rounded-md border border-dashed text-muted-foreground">
                <ImageIcon className="size-5" aria-hidden />
              </div>
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading || !canUpload}>
              <Upload className="size-4" />
              {uploading ? "Wgrywam…" : block.storage_path ? "Zmień zdjęcie" : "Wgraj zdjęcie"}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              aria-label={block.storage_path ? "Zmień zdjęcie" : "Wgraj zdjęcie"}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUpload(f);
                e.target.value = "";
              }}
            />
          </div>
          {!canUpload && !block.storage_path && <p className="text-xs text-muted-foreground">Sekcja ma już {MAX_BLOCK_IMAGES} zdjęć.</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            <Input aria-label="Opis zdjęcia" value={block.alt ?? ""} onChange={(e) => onChange({ alt: e.target.value })} maxLength={200} placeholder="Opis dla czytników ekranu (opcjonalnie)" />
            <Input aria-label="Link po kliknięciu w zdjęcie" value={block.href ?? ""} onChange={(e) => onChange({ href: e.target.value })} placeholder="Link po kliknięciu (opcjonalnie)" />
          </div>
        </div>
      )}

      {block.kind === "wideo" && (
        <div className="flex flex-col gap-1">
          <Input aria-label="Link do filmu" value={block.url} onChange={(e) => onChange({ url: e.target.value })} placeholder="https://www.youtube.com/watch?v=…" />
          {block.url.trim() && !parseVideoUrl(block.url) && (
            <p className="text-xs text-destructive">Obsługujemy linki z YouTube i Vimeo.</p>
          )}
        </div>
      )}

      {block.kind === "cytat" && (
        <div className="flex flex-col gap-2">
          <Textarea aria-label="Treść cytatu" value={block.text} onChange={(e) => onChange({ text: e.target.value })} rows={3} maxLength={1000} placeholder="np. Najlepszy dzień w roku dla naszego zespołu HR." />
          <div className="grid gap-2 sm:grid-cols-2">
            <Input aria-label="Autor cytatu" value={block.author ?? ""} onChange={(e) => onChange({ author: e.target.value })} maxLength={120} placeholder="Autor (opcjonalnie)" />
            <Input aria-label="Rola autora" value={block.role ?? ""} onChange={(e) => onChange({ role: e.target.value })} maxLength={120} placeholder="Stanowisko, firma (opcjonalnie)" />
          </div>
        </div>
      )}

      {block.kind === "lista" && (
        <div className="flex flex-col gap-2">
          <Textarea aria-label="Punkty listy" value={block.text} onChange={(e) => onChange({ text: e.target.value })} rows={4} placeholder={"Jeden punkt w linii, np.\nWarsztaty w małych grupach\nNetworking przy kawie"} />
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Ikona przy punktach" value={block.icon ?? "check"} onChange={(e) => onChange({ icon: e.target.value })} className={`${selectClass} w-auto`}>
              {HIGHLIGHT_ICONS.map((icon) => (
                <option key={icon} value={icon}>
                  {HIGHLIGHT_ICON_LABELS[icon]}
                </option>
              ))}
            </select>
            <span className={`text-xs ${listItems(block.text).length > LIST_MAX_ITEMS ? "text-destructive" : "text-muted-foreground"}`}>
              Punkty: {listItems(block.text).length}/{LIST_MAX_ITEMS}
            </span>
          </div>
        </div>
      )}

      {block.kind === "mapa" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Input aria-label="Adres na mapie" value={block.address} onChange={(e) => onChange({ address: e.target.value })} maxLength={200} placeholder="np. Targowa 1, Łódź" />
          <Input aria-label="Nazwa miejsca" value={block.label ?? ""} onChange={(e) => onChange({ label: e.target.value })} maxLength={120} placeholder="Nazwa miejsca (opcjonalnie)" />
          <p className="text-xs text-muted-foreground sm:col-span-2">Mapa Google ładuje się dopiero po kliknięciu „Pokaż mapę” na stronie.</p>
        </div>
      )}

      {block.kind === "odstep" && (
        <select aria-label="Wielkość odstępu" value={block.size ?? "maly"} onChange={(e) => onChange({ size: e.target.value === "duzy" ? "duzy" : "maly" })} className={selectClass}>
          <option value="maly">Mały</option>
          <option value="duzy">Duży</option>
        </select>
      )}
    </div>
  );
}

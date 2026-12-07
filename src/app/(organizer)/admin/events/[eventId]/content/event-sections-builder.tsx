"use client";

import { useRef, useState, useTransition, useOptimistic } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { toast } from "sonner";
import {
  GripVertical,
  Pencil,
  Trash2,
  Plus,
  ChevronDown,
  LayoutGrid,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyList } from "@/components/admin-section";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import Link from "next/link";
import { pluralizePl } from "@/lib/format";
import type { EventSection, SectionType } from "@/lib/event-sections";
import {
  SECTION_TYPE_LABELS,
  SECTION_TYPE_HINTS,
  ALL_SECTION_TYPES,
} from "@/lib/event-sections";
import {
  ALWAYS_VISIBLE_BLOCK,
  BUILTIN_EDIT,
  BUILTIN_LABELS,
  BUILTIN_MENU_LABELS,
  resolvePageLayout,
  type LayoutItem,
} from "@/lib/event-page-layout";
import {
  createEventSection,
  toggleEventSection,
  deleteEventSection,
  reorderEventSections,
} from "./event-sections-actions";
import { EventSectionForm } from "./event-section-form";
import { SectionStyleDialog } from "./section-style-dialog";
import { RegisterIntroDialog } from "./register-intro-dialog";
import { PageTemplatesDialog } from "./page-templates-dialog";
import { TEMPLATE_EXAMPLE_KEY } from "@/lib/page-templates";
import type { PreviewEvent } from "./section-live-preview";
import { describeSectionStyle, parseSectionStyle } from "@/lib/event-section-style";

interface Props {
  eventId: string;
  initialSections: EventSection[];
  /** Kreator strony w pakiecie — bez niego kolejności i bloków stałych nie da się zmieniać. */
  canArrange?: boolean;
  /** Kolor, styl strony i daty — do podglądu na żywo w oknach edycji. */
  previewEvent?: PreviewEvent;
}

export function EventSectionsBuilder({ eventId, initialSections, canArrange = true, previewEvent }: Props) {
  const [items, setOptimisticItems] = useOptimistic(resolvePageLayout(initialSections));
  const [editingSection, setEditingSection] = useState<EventSection | null>(null);
  const [showTypeMenu, setShowTypeMenu] = useState(false);
  const [, startTransition] = useTransition();
  // Zapisy po kolei: zmiana widoczności zaraz po przeciągnięciu nie może się z nim ścigać
  // (pierwszy zapis układu tworzy wiersze bloków stałych).
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(job, job);
    queue.current = next.catch(() => {});
    return next;
  };

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = items.findIndex((s) => s.key === active.id);
    const newIndex = items.findIndex((s) => s.key === over.id);
    const reordered = arrayMove(items, oldIndex, newIndex);

    startTransition(async () => {
      setOptimisticItems(reordered);
      const result = await enqueue(() => reorderEventSections(eventId, reordered.map((s) => s.key)));
      if (!result.ok) toast.error(result.error ?? "Nie udało się zapisać kolejności.");
    });
  }

  function handleToggle(key: string, enabled: boolean) {
    startTransition(async () => {
      setOptimisticItems(items.map((s) => (s.key === key ? { ...s, enabled } : s)));
      const result = await enqueue(() => toggleEventSection(eventId, key, enabled));
      if (!result.ok) toast.error(result.error ?? "Nie udało się zmienić widoczności.");
    });
  }

  function handleDelete(key: string) {
    startTransition(async () => {
      setOptimisticItems(items.filter((s) => s.key !== key));
      const result = await enqueue(() => deleteEventSection(eventId, key));
      if (!result.ok) toast.error(result.error ?? "Nie udało się usunąć sekcji.");
    });
  }

  function handleAdd(type: SectionType) {
    setShowTypeMenu(false);
    startTransition(async () => {
      const result = await enqueue(() => createEventSection(eventId, type));
      if (!result.ok) toast.error(result.error ?? "Nie udało się dodać sekcji.");
    });
  }

  const hasSections = items.some((i) => i.kind === "section");

  return (
    <div className="flex flex-col gap-4">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={items.map((s) => s.key)}
          strategy={verticalListSortingStrategy}
        >
          <ol className="flex flex-col gap-2" aria-label="Układ strony wydarzenia">
            {items.map((item) => (
              <SortableSectionRow
                previewEvent={previewEvent}
                key={item.key}
                eventId={eventId}
                item={item}
                canArrange={canArrange}
                onEdit={() => item.kind === "section" && setEditingSection(item.section)}
                onToggle={(enabled) => handleToggle(item.key, enabled)}
                onDelete={() => handleDelete(item.key)}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>

      {!hasSections && (
        <EmptyList
          icon={LayoutGrid}
          title="Nie masz jeszcze sekcji dodatkowych."
          text="Dodaj np. tekst ze zdjęciem, wideo, odliczanie, liczby, opinie albo logotypy i ustaw je między blokami."
        />
      )}

      <div className="relative flex flex-wrap items-center gap-2">
        <Button
          onClick={() => setShowTypeMenu((v) => !v)}
          aria-expanded={showTypeMenu}
          className="flex items-center gap-1"
        >
          <Plus className="size-4" />
          Dodaj sekcję
          <ChevronDown className="size-4 ml-1" />
        </Button>
        {canArrange && (
          <PageTemplatesDialog eventId={eventId} existingSections={items.filter((i) => i.kind === "section").length} />
        )}
        {showTypeMenu && (
          <div className="absolute left-0 top-full z-20 mt-1 grid w-[min(36rem,calc(100vw-2rem))] gap-0.5 overflow-hidden rounded-xl border bg-popover p-1 shadow-lg sm:grid-cols-2">
            {ALL_SECTION_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => handleAdd(type)}
                className="flex flex-col rounded-lg px-3 py-2 text-left transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                <span className="text-sm font-medium">{SECTION_TYPE_LABELS[type]}</span>
                <span className="text-xs text-muted-foreground">{SECTION_TYPE_HINTS[type]}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {editingSection && (
        <EventSectionForm
          eventId={eventId}
          section={editingSection}
          open={!!editingSection}
          onClose={() => setEditingSection(null)}
          previewEvent={previewEvent}
        />
      )}
    </div>
  );
}

// ---- Sortable row -------------------------------------------------------

interface RowProps {
  eventId: string;
  item: LayoutItem;
  canArrange: boolean;
  onEdit: () => void;
  onToggle: (enabled: boolean) => void;
  onDelete: () => void;
  previewEvent?: PreviewEvent;
}

function SortableSectionRow({ eventId, item, canArrange, onEdit, onToggle, onDelete, previewEvent }: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.key, disabled: !canArrange });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const builtin = item.kind === "builtin";
  const label = builtin ? BUILTIN_LABELS[item.type] : SECTION_TYPE_LABELS[item.type];
  const canToggle = builtin ? canArrange && item.type !== ALWAYS_VISIBLE_BLOCK : true;

  return (
    <li
      ref={setNodeRef}
      style={style}
      data-builtin={builtin ? "true" : undefined}
      className={`flex items-center gap-2 rounded-2xl border px-3 py-2.5 shadow-xs ${
        builtin ? "border-dashed bg-muted/30" : "bg-card"
      } ${item.enabled ? "" : "opacity-70"}`}
    >
      {canArrange && (
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="cursor-grab text-muted-foreground hover:text-foreground active:cursor-grabbing touch-none"
          aria-label={`Przeciągnij, aby zmienić kolejność: ${label}`}
        >
          <GripVertical className="size-4" />
        </button>
      )}

      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {builtin ? (
            <span className="shrink-0 text-sm font-medium">{label}</span>
          ) : (
            <Badge variant="secondary" className="shrink-0 text-xs">
              {label}
            </Badge>
          )}
          {!item.enabled && <span className="shrink-0 text-xs text-muted-foreground">ukryta</span>}
          {builtin ? (
            <span className="text-xs text-muted-foreground">
              Blok stały · treść w zakładce{" "}
              <Link
                href={`/admin/events/${eventId}${BUILTIN_EDIT[item.type].path}`}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                {BUILTIN_EDIT[item.type].label}
              </Link>
              {item.type === ALWAYS_VISIBLE_BLOCK && " · zawsze widoczny"}
              {item.type === ALWAYS_VISIBLE_BLOCK && typeof item.content.intro === "object" && item.content.intro !== null && (
                <span className="block text-primary">z tekstem obok formularza</span>
              )}
              {describeSectionStyle(parseSectionStyle(item.content.style)) && (
                <span className="block text-primary">{describeSectionStyle(parseSectionStyle(item.content.style))}</span>
              )}
            </span>
          ) : (
            <>
              {item.section.content[TEMPLATE_EXAMPLE_KEY] === true && (
                <Badge variant="outline" className="shrink-0 border-amber-300 bg-amber-50 text-xs text-amber-800">
                  Przykład: uzupełnij i pokaż
                </Badge>
              )}
              <SectionPreview section={item.section} />
              {describeSectionStyle(parseSectionStyle(item.section.content.style)) && (
                <span className="text-xs text-primary">{describeSectionStyle(parseSectionStyle(item.section.content.style))}</span>
              )}
            </>
          )}
        </div>
      </div>

      {builtin && canArrange && item.type === ALWAYS_VISIBLE_BLOCK && (
        <RegisterIntroDialog eventId={eventId} sectionKey={item.key} content={item.content} />
      )}

      {builtin && canArrange && (
        <SectionStyleDialog
          eventId={eventId}
          sectionKey={item.key}
          content={item.content}
          label={label}
          builtinMenuLabel={BUILTIN_MENU_LABELS[item.type]}
        />
      )}

      {canToggle && (
        <label
          className="flex items-center gap-1.5 cursor-pointer shrink-0"
          title={item.enabled ? "Ukryj na stronie" : "Pokaż na stronie"}
        >
          <input
            type="checkbox"
            className="sr-only"
            checked={item.enabled}
            aria-label={`Widoczna na stronie: ${label}`}
            onChange={(e) => onToggle(e.target.checked)}
          />
          <div
            className={`relative inline-flex h-5 w-9 rounded-full transition-colors ${
              item.enabled ? "bg-primary" : "bg-muted"
            }`}
          >
            <div
              className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                item.enabled ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </div>
        </label>
      )}

      {!builtin && (
        <>
          {canArrange && (
            <SectionStyleDialog
              eventId={eventId}
              sectionKey={item.key}
              content={item.section.content}
              label={label}
              preview={previewEvent ? { event: previewEvent, type: item.section.type } : undefined}
            />
          )}
          <Button type="button" variant="ghost" size="sm" onClick={onEdit} aria-label={`Edytuj sekcję: ${label}`}>
            <Pencil className="size-4" />
          </Button>

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="ghost" size="sm" aria-label={`Usuń sekcję: ${label}`}>
                <Trash2 className="size-4 text-destructive" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Usunąć sekcję?</AlertDialogTitle>
                <AlertDialogDescription>
                  Ta operacja jest nieodwracalna. Sekcja zostanie trwale usunięta.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Anuluj</AlertDialogCancel>
                <AlertDialogAction onClick={onDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                  Usuń
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </li>
  );
}

function SectionPreview({ section }: { section: EventSection }) {
  const c = section.content as Record<string, unknown>;
  let preview = "";
  if (c.heading && typeof c.heading === "string") preview = c.heading;
  else if (c.address && typeof c.address === "string") preview = c.address as string;
  else if (c.url && typeof c.url === "string") preview = c.url as string;
  else if (c.body && typeof c.body === "string") preview = (c.body as string).slice(0, 60);
  else if (Array.isArray(c.items) && c.items.length > 0) preview = `${c.items.length} element(ów)`;
  else if (Array.isArray(c.columns)) {
    const blocks = c.columns.reduce((n: number, col) => n + (Array.isArray(col) ? col.length : 0), 0);
    if (blocks > 0) preview = `${blocks} ${pluralizePl(blocks, ["blok", "bloki", "bloków"])}`;
  } else if (Array.isArray(c.images) && c.images.length > 0) preview = `${c.images.length} zdjęć`;

  if (!preview) return <span className="text-xs text-muted-foreground italic truncate">(pusta)</span>;
  return <span className="text-xs text-muted-foreground truncate">{preview}</span>;
}

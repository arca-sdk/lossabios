import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DndContextProps,
} from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { GripVertical } from "lucide-react";
import type { Entry } from "@/lib/menu-items";
import { cn } from "@/lib/utils";

const modifiers = [restrictToVerticalAxis, restrictToParentElement];
const accessibility: DndContextProps["accessibility"] = {
  screenReaderInstructions: {
    draggable: "Arrastrá para reordenar o usá las flechas arriba y abajo. Escape cancela.",
  },
  announcements: {
    onDragStart: ({ active }) => `Moviendo ${active.data.current?.name}.`,
    onDragOver: ({ over }) =>
      over ? `Posición ${over.data.current?.sortable.index + 1}.` : undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => "Movimiento cancelado.",
  },
};

type ListProps = {
  items: Entry[];
  disabled: boolean;
  onMove: (entry: Entry, index: number) => void;
  children: (entry: Entry, handle: ReactNode, dragging: boolean) => ReactNode;
};

/** Each category and each drink's flavors have their own drop targets. */
export function OrderableList({ items, disabled, onMove, children }: ListProps) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const [picked, setPicked] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [minHeight, setMinHeight] = useState<number>();
  const list = useRef<HTMLUListElement>(null);
  const movedTo = useRef<number | null>(null);
  const selected = items.find((entry) => entry.item.key === picked);

  useLayoutEffect(() => {
    if (movedTo.current === null) return;
    const row = list.current?.children[movedTo.current];
    movedTo.current = null;
    // A moved node can lose focus or land behind the sticky save bar.
    const handle = row?.querySelector<HTMLButtonElement>("[data-menu-handle]");
    handle?.focus({ preventScroll: true });
    handle?.scrollIntoView?.({ block: "nearest" });
  }, [items]);

  function move(entry: Entry, to: number) {
    setPicked(null);
    if (disabled || !items[to] || items[to].item.key === entry.item.key) return;
    movedTo.current = to;
    setAnnouncement(`${entry.item.name}, posición ${to + 1} de ${items.length}.`);
    onMove(entry, to);
  }

  if (!items.length) return null;
  const flavors = !!items[0].parent;
  return (
    <DndContext
      sensors={sensors}
      modifiers={modifiers}
      collisionDetection={closestCenter}
      autoScroll={{ interval: 12, acceleration: 8 }}
      accessibility={accessibility}
      onDragStart={() => {
        setPicked(null);
        // An open drink folds up while moving. Reserve just enough space to
        // keep the page from jumping up and pulling the grip off the finger.
        const below = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
        setMinHeight(Math.max(0, (list.current?.offsetHeight ?? 0) - below));
      }}
      onDragCancel={() => setMinHeight(undefined)}
      onDragEnd={({ active, over }) => {
        setMinHeight(undefined);
        if (!over) return;
        const entry = items.find(({ item }) => item.key === active.id);
        const target = items.findIndex(({ item }) => item.key === over.id);
        if (entry) move(entry, target);
      }}
    >
      <SortableContext
        items={items.map(({ item }) => item.key)}
        strategy={verticalListSortingStrategy}
        disabled={disabled}
      >
        <span className="sr-only" aria-live="polite">
          {announcement}
        </span>
        {flavors && (
          <div className="flex justify-between pt-3 pb-1 text-xs font-medium text-muted-foreground">
            <span>Sabores</span>
            <span>Disponible</span>
          </div>
        )}
        <div style={{ minHeight }}>
          <ul
            ref={list}
            className={flavors ? cn("divide-y", items.length > 1 && "-ml-3") : "grid gap-2.5"}
            onBlur={(event) => {
              const next = event.relatedTarget;
              const handle = next instanceof Element && next.closest("[data-menu-handle]");
              if (!handle || handle.closest("ul") !== event.currentTarget) setPicked(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setPicked(null);
            }}
          >
            {items.map((entry, index) => (
              <SortableRow
                key={entry.item.key}
                entry={entry}
                picked={entry === selected}
                onPick={() => (selected ? move(selected, index) : setPicked(entry.item.key))}
                onMove={(step) => move(entry, index + step)}
              >
                {children}
              </SortableRow>
            ))}
          </ul>
        </div>
      </SortableContext>
    </DndContext>
  );
}

function SortableRow({
  entry,
  picked,
  onPick,
  onMove,
  children,
}: {
  entry: Entry;
  picked: boolean;
  onPick: () => void;
  onMove: (step: number) => void;
  children: ListProps["children"];
}) {
  const { item, parent } = entry;
  const name = "zh" in item && item.zh ? item.name + " · " + item.zh : item.name;
  const {
    items,
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: item.key,
    data: { name },
    attributes: { roleDescription: "control de orden" },
  });
  const handle = items.length > 1 && (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      data-menu-handle=""
      aria-label={`Mover ${name}`}
      aria-pressed={picked || isDragging}
      aria-keyshortcuts="ArrowUp ArrowDown"
      className={cn(
        "grid min-h-11 w-11 shrink-0 cursor-grab touch-none scroll-mt-32 scroll-mb-24 place-items-center self-stretch rounded-lg text-muted-foreground select-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing aria-pressed:text-[#765634] dark:aria-pressed:text-[#e5c597]",
        parent && "-mr-2",
      )}
      onClick={onPick}
      onKeyDown={(event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          if (!isDragging) onMove(event.key === "ArrowUp" ? -1 : 1);
        }
      }}
    >
      <GripVertical className="pointer-events-none size-5" aria-hidden="true" />
    </button>
  );

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: transform ? `translate3d(0, ${transform.y}px, 0)` : undefined,
        transition,
      }}
      className={cn(
        "min-w-0 motion-reduce:transition-none!",
        (isDragging || picked) && "relative rounded-xl bg-card ring-2 ring-[#97734c]",
        isDragging && "z-30 shadow-lg",
      )}
    >
      {children(entry, handle, isDragging)}
      {picked && (
        <p role="status" className="px-3 pb-2 text-xs text-muted-foreground">
          Tocá los puntos de otra fila para moverlo ahí.
        </p>
      )}
    </li>
  );
}

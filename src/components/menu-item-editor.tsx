import { useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Trash2, Upload } from "lucide-react";

import {
  MENU_MAX_PRICE,
  MENU_NAME_MAX_LENGTH,
  SERVICES,
  parseAmount,
  type BuffetSlotKind,
} from "../../convex/lib/menu";
import { Availability, PhotoThumb } from "./menu-controls";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Field, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import {
  DAYS,
  SECTIONS,
  SERVICE_LABELS,
  SLOT_KINDS,
  itemLabel,
  patchEntry,
  position,
  updateEntry,
  type Entry,
  type Selection,
} from "@/lib/menu-items";
import type { DraftSlot, MenuDraft } from "@/lib/menu-draft";
import { deleteUnusedPhotos, photoUploadMessage, uploadMenuPhoto } from "@/lib/menu-photo-upload";

interface EditorProps {
  draft: MenuDraft;
  target: Selection;
  onCancel: () => void;
  onApply: (draft: MenuDraft, uploaded?: string) => void;
}

/** Keep the edit local until the visible fields pass validation. */
export function MenuItemEditor({ draft, target, onApply, onCancel }: EditorProps) {
  const buffet = target.section === "buffet";
  const creating = !buffet && position(draft, target).index < 0;
  const title = buffet
    ? DAYS[target.day]
    : (creating ? "Agregar " : "Editar ") + itemLabel(target.section, target.parent);

  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader className="pr-6">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {buffet ? "Precios del buffet" : (target.parent?.name ?? SECTIONS[target.section])}
          </DialogDescription>
        </DialogHeader>
        {buffet ? (
          <DayForm
            slots={draft.buffet[target.day]}
            onCancel={onCancel}
            onApply={(slots) => {
              if (slots === draft.buffet[target.day]) return onCancel();
              onApply({ ...draft, buffet: { ...draft.buffet, [target.day]: slots } });
            }}
          />
        ) : (
          <ItemForm draft={draft} target={target} onCancel={onCancel} onApply={onApply} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Done({ onCancel, uploading }: { onCancel: () => void; uploading?: boolean }) {
  return (
    <div className="flex justify-end gap-2 border-t pt-3">
      <Button type="button" className="h-10" variant="outline" onClick={onCancel}>
        Cancelar
      </Button>
      <Button
        type="submit"
        className="h-10 bg-[#735332] text-white hover:bg-[#5a4026]"
        disabled={uploading}
      >
        {uploading ? "Subiendo foto…" : "Listo"}
      </Button>
    </div>
  );
}

function ItemForm({ draft, target, onCancel, onApply }: EditorProps & { target: Entry }) {
  const id = useId();
  const [entry, setEntry] = useState<Entry>(target);
  const { item } = entry;
  const { index, count } = position(draft, target);
  const [order, setOrder] = useState(index);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const request = useRef<AbortController | null>(null);
  // Only the new upload belongs to this dialog. Earlier edits and the saved
  // photo remain owned by the page until the entire menu is saved or discarded.
  const uploaded = useRef<string | undefined>(undefined);
  useEffect(
    () => () => {
      request.current?.abort();
      if (uploaded.current) deleteUnusedPhotos([uploaded.current]);
    },
    [],
  );

  function patch(fields: Partial<Entry["item"]>) {
    setEntry((current) => patchEntry(current, fields));
  }

  function setPhoto(url?: string) {
    if (uploaded.current) deleteUnusedPhotos([uploaded.current]);
    uploaded.current = url;
    setPhotoError("");
    patch({ image: url ?? "" });
  }

  async function upload(file: File) {
    const controller = new AbortController();
    request.current = controller;
    setPhotoError("");
    setUploading(true);
    try {
      const url = await uploadMenuPhoto(file, controller.signal);
      if (controller.signal.aborted) deleteUnusedPhotos([url]);
      else setPhoto(url);
    } catch (error) {
      if (!controller.signal.aborted) setPhotoError(photoUploadMessage(error));
    } finally {
      if (!controller.signal.aborted) setUploading(false);
    }
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (uploading) return;
        if (entry === target && index === order && index >= 0) return onCancel();
        const photo = uploaded.current;
        uploaded.current = undefined;
        onApply(updateEntry(draft, entry, order), photo);
      }}
    >
      <NameField
        id={id}
        label={entry.parent ? "Nombre del sabor" : "Nombre"}
        value={item.name}
        onChange={(name) => patch({ name })}
      />
      {"individual" in item && (
        <div className="grid grid-cols-2 gap-3">
          <AmountField
            id={id + "-individual"}
            label="Individual"
            value={item.individual}
            onChange={(individual) => patch({ individual })}
          />
          <AmountField
            id={id + "-combo"}
            label="Combo"
            value={item.combo}
            onChange={(combo) => patch({ combo })}
          />
        </div>
      )}
      {"price" in item && (
        <AmountField
          id={id + "-price"}
          label={"flavors" in item ? "Precio para todos los sabores" : "Precio"}
          value={item.price}
          onChange={(price) => patch({ price })}
        />
      )}
      <div className="flex items-center justify-between">
        <span>{"flavors" in item ? "Bebida disponible" : "Disponible"}</span>
        <Availability
          name={item.name}
          outOfStock={item.outOfStock}
          onChange={(outOfStock) => patch({ outOfStock })}
        />
      </div>
      {"zh" in item && (
        <details>
          <summary className="cursor-pointer py-2 font-medium">
            {"image" in item ? "Foto y nombre en chino" : "Nombre en chino"}
          </summary>
          <div className="grid gap-3 pt-2">
            {"image" in item && (
              <div className="flex flex-wrap items-center gap-3">
                {(item.image || uploading) && (
                  <PhotoThumb value={item.image} name={item.name} uploading={uploading} />
                )}
                <PhotoField
                  value={item.image}
                  what={item.name || "este sabor"}
                  uploading={uploading}
                  onRemove={() => setPhoto()}
                  onUpload={upload}
                />
              </div>
            )}
            <NameField
              id={id + "-zh"}
              label="En chino (opcional)"
              value={item.zh}
              required={false}
              lang="zh-Hant"
              onChange={(zh) => patch({ zh })}
            />
          </div>
        </details>
      )}
      {photoError && (
        <p role="alert" className="text-destructive">
          {photoError}
        </p>
      )}
      {index >= 0 && (
        <details>
          <summary className="cursor-pointer py-2 font-medium">Ordenar o quitar</summary>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                className="size-10"
                aria-label="Subir"
                disabled={order === 0}
                onClick={() => setOrder(order - 1)}
              >
                <ArrowUp />
              </Button>
              <span className="px-2 tabular-nums">
                {order + 1} de {count}
              </span>
              <Button
                type="button"
                variant="outline"
                className="size-10"
                aria-label="Bajar"
                disabled={order === count - 1}
                onClick={() => setOrder(order + 1)}
              >
                <ArrowDown />
              </Button>
            </div>
            <Button
              type="button"
              variant="destructive"
              className="h-10"
              onClick={() => {
                if (window.confirm(`¿Quitar «${target.item.name}» del menú?`)) {
                  onApply(updateEntry(draft, target, "remove"));
                }
              }}
            >
              <Trash2 /> Quitar
            </Button>
          </div>
        </details>
      )}
      <Done onCancel={onCancel} uploading={uploading} />
    </form>
  );
}

type DaySlots = MenuDraft["buffet"]["mon"];

function DayForm({
  slots,
  onApply,
  onCancel,
}: {
  slots: DaySlots;
  onApply: (slots: DaySlots) => void;
  onCancel: () => void;
}) {
  const [day, setDay] = useState(slots);
  const id = useId();
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onApply(day);
      }}
    >
      {SERVICES.map((service) => (
        <SlotEditor
          key={service}
          id={id + service}
          label={SERVICE_LABELS[service]}
          slot={day[service]}
          onChange={(slot) => setDay({ ...day, [service]: slot })}
        />
      ))}
      <p className="text-xs text-muted-foreground">
        Esto solo cambia los precios del menú. Para cerrar un día, usá Cierres.
      </p>
      <Done onCancel={onCancel} />
    </form>
  );
}

function SlotEditor({
  id,
  label,
  slot,
  onChange,
}: {
  id: string;
  label: string;
  slot: DraftSlot;
  onChange: (slot: DraftSlot) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 sm:items-start">
      <Field>
        <FieldLabel htmlFor={`${id}-kind`} className="text-xs">
          {label}
        </FieldLabel>
        <Select
          value={slot.kind}
          onValueChange={(kind) => {
            if (kind) onChange({ ...slot, kind: kind as BuffetSlotKind });
          }}
        >
          <SelectTrigger id={`${id}-kind`} className="h-10 w-full">
            <SelectValue>{SLOT_KINDS[slot.kind]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(SLOT_KINDS) as BuffetSlotKind[]).map((kind) => (
              <SelectItem key={kind} value={kind}>
                {SLOT_KINDS[kind]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {slot.kind !== "closed" ? (
        <AmountField
          id={`${id}-amount`}
          label={slot.kind === "weight" ? "Precio por kilo" : "Precio tenedor libre"}
          value={slot.amount}
          onChange={(amount) => onChange({ ...slot, amount })}
        />
      ) : null}
      {slot.kind === "flat" ? (
        <AmountField
          id={`${id}-takeout`}
          label="Para llevar, por kilo (opcional)"
          value={slot.takeoutAmount}
          required={false}
          onChange={(takeoutAmount) => onChange({ ...slot, takeoutAmount })}
        />
      ) : null}
    </div>
  );
}

/**
 * The buttons for a flavor's photo, which the staff upload from the phone
 * or the computer: it goes up as soon as it's picked (`uploadMenuPhoto`) and
 * shows on /menu once the menu is saved. Uploading another replaces it, and
 * it can be removed.
 */
function PhotoField({
  value,
  what,
  uploading,
  onRemove,
  onUpload,
}: {
  /** The photo's URL or path, or empty for none. */
  value: string;
  /** Names the flavor in the buttons' labels. */
  what: string;
  uploading: boolean;
  onRemove: () => void;
  onUpload: (file: File) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const hasPhoto = value !== "";
  const uploadLabel = hasPhoto ? "Cambiar foto" : "Subir foto";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={`${uploadLabel} de ${what}`}
        disabled={uploading}
        onClick={() => fileInput.current?.click()}
      >
        <Upload aria-hidden="true" />
        {uploading ? "Subiendo…" : uploadLabel}
      </Button>
      {hasPhoto ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Quitar foto de ${what}`}
          disabled={uploading}
          onClick={onRemove}
        >
          Quitar foto
        </Button>
      ) : null}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Picking the same file again must fire `change` again.
          event.target.value = "";
          if (file) onUpload(file);
        }}
      />
    </div>
  );
}

function NameField({
  id,
  label,
  value,
  onChange,
  required = true,
  lang,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  lang?: string;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id} className="text-xs">
        {label}
      </FieldLabel>
      <Input
        id={id}
        value={value}
        required={required}
        pattern={required ? ".*\\S.*" : undefined}
        className="h-10"
        lang={lang}
        maxLength={MENU_NAME_MAX_LENGTH}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

/** A price in pesos, as the staff type it (`parseAmount` reads it on save). */
function AmountField({
  id,
  label,
  value,
  onChange,
  required = true,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id} className="text-xs">
        {label}
      </FieldLabel>
      <div className="relative">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground"
        >
          $
        </span>
        <Input
          id={id}
          value={value}
          required={required}
          inputMode="numeric"
          ref={(input) => {
            if (!input) return;
            const amount = parseAmount(value);
            const valid =
              (!required && !value.trim()) ||
              (amount !== undefined && amount > 0 && amount <= MENU_MAX_PRICE);
            input.setCustomValidity(
              valid ? "" : "Ingresá un precio en pesos, sin centavos (25000 o 25.000).",
            );
          }}
          autoComplete="off"
          className="h-10 pl-6 tabular-nums"
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </Field>
  );
}

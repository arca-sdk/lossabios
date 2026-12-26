import { memo, useCallback, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, useBlocker } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { ConvexError } from "convex/values";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";

import { api } from "../../convex/_generated/api";
import type { SaveMenuError } from "../../convex/menu";
import {
  MENU_NAME_MAX_LENGTH,
  SERVICES,
  WEEKDAY_KEYS,
  uploadedPhotos,
  type BuffetSlotKind,
  type MenuService,
  type WeekdayKey,
} from "../../convex/lib/menu";
import { DeferredItems } from "@/components/deferred-items";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { adminTabQuery } from "@/lib/admin-tab-query";
import { cn } from "@/lib/utils";
import {
  fromDraft,
  moveAt,
  newBeverage,
  newDish,
  newFlavor,
  newRamen,
  removeAt,
  replaceAt,
  toDraft,
  withFlavorImage,
  type DraftBeverage,
  type DraftDish,
  type DraftFlavor,
  type DraftRamen,
  type DraftSlot,
  type MenuDraft,
} from "@/lib/menu-draft";
import {
  deleteUnusedPhotos,
  photoUploadMessage,
  uploadMenuPhoto,
} from "@/lib/menu-photo-upload";

export const Route = createFileRoute("/admin/_authed/_admin/menu")({
  component: MenuEditorPage,
});

const DAY_LABELS: Record<WeekdayKey, string> = {
  mon: "Lunes",
  tue: "Martes",
  wed: "Miércoles",
  thu: "Jueves",
  fri: "Viernes",
  sat: "Sábado",
  sun: "Domingo",
};

const SERVICE_LABELS: Record<MenuService, string> = {
  lunch: "Almuerzo",
  dinner: "Cena",
};

const SLOT_KINDS: Record<BuffetSlotKind, string> = {
  weight: "Por kilo",
  flat: "Tenedor libre",
  closed: "Cerrado",
};

/** Whole pesos, with or without the thousands' dots: what `parseAmount` reads. */
const AMOUNT_PATTERN = "[0-9]+|[0-9]{1,3}(\\.[0-9]{3})+";
const AMOUNT_TITLE = "En pesos, sin centavos: 25000 o 25.000.";

/**
 * The flavor photos being uploaded and those that failed, by the flavor's
 * key, and how to upload one. Passed down to each flavor's photo field.
 */
interface PhotoUploads {
  uploading: (key: string) => boolean;
  error: (key: string) => string | undefined;
  upload: (key: string, file: File) => void;
}

/**
 * The menu /menu shows: prices, dishes and drinks, and what's out of stock
 * today. The staff edit a copy and save it whole; /menu follows the saved
 * menu live (`convex/menu.ts`).
 */
function MenuEditorPage() {
  const { initialPage } = Route.useRouteContext();
  const { isAuthenticated } = useConvexAuth();
  const { data, isError, isPlaceholderData } = useQuery({
    ...adminTabQuery(api.menu.forStaff, isAuthenticated ? {} : "skip"),
    placeholderData: initialPage?.kind === "menu" ? initialPage.data : undefined,
  });
  const saved = useMemo(() => (data ? toDraft(data.content) : undefined), [data]);

  // The staff's changes, made to version `version` of the menu. Null while
  // there are none: the page then shows the saved menu as it changes.
  const [edit, setEdit] = useState<{ draft: MenuDraft; version: number } | null>(
    null,
  );
  const [badPrice, setBadPrice] = useState(false);
  // Flavor photos on their way to the store, by the flavor's key, each with
  // the way to stop it; and the reason of those that failed.
  const [uploads, setUploads] = useState<ReadonlyMap<string, AbortController>>(
    () => new Map(),
  );
  const [photoErrors, setPhotoErrors] = useState<
    Readonly<Record<string, string>>
  >({});
  // Photos uploaded since the last save or discard. Those the saved menu
  // doesn't show are deleted then (`deleteUnusedPhotos`).
  const uploadedPhotoUrls = useRef<string[]>([]);

  const saveMenu = useConvexMutation(api.menu.save);
  const save = useMutation({
    mutationFn: saveMenu,
    onSuccess: () => setEdit(null),
  });

  const dirty = edit !== null;
  useBlocker({
    shouldBlockFn: () =>
      !window.confirm(
        "Tenés cambios sin guardar en el menú. ¿Salir sin guardarlos?",
      ),
    enableBeforeUnload: dirty,
    disabled: !dirty,
  });

  // Preserve the identity of the other sections' props during each keystroke.
  // Always apply a change to the latest draft, including any completed uploads.
  const resetSave = save.reset;
  const change = useCallback((update: (current: MenuDraft) => MenuDraft) => {
    if (!saved || !data || isPlaceholderData) return;
    resetSave();
    setBadPrice(false);
    setEdit((current) =>
      current
        ? { ...current, draft: update(current.draft) }
        : { draft: update(saved), version: data.version },
    );
  }, [data, saved, isPlaceholderData, resetSave]);

  const editors = useMemo(() => {
    function section<K extends keyof MenuDraft>(key: K) {
      return (value: MenuDraft[K]) => change((d) => ({ ...d, [key]: value }));
    }
    return {
      buffet: section("buffet"),
      ramen: section("ramen"),
      planchas: section("planchas"),
      beverages: section("beverages"),
      asianBeverages: section("asianBeverages"),
    };
  }, [change]);

  function discard() {
    for (const controller of uploads.values()) controller.abort();
    setUploads(new Map());
    setPhotoErrors({});
    deleteUnusedPhotos(takeUploadedPhotos());
    save.reset();
    setBadPrice(false);
    setEdit(null);
  }

  /** The photos uploaded since the last save or discard, forgetting them. */
  function takeUploadedPhotos(): string[] {
    const urls = uploadedPhotoUrls.current;
    uploadedPhotoUrls.current = [];
    return urls;
  }

  /**
   * Uploads `file` as the photo of the flavor whose key is `key`, and sets it
   * on the flavor once it's in the store. Starting it is a change, so leaving
   * the page asks first; the menu can't be saved until it ends.
   */
  const uploadPhoto = useCallback((key: string, file: File) => {
    if (!data || isPlaceholderData) return;
    const controller = new AbortController();
    change((d) => d);
    setUploads((current) => new Map(current).set(key, controller));
    setPhotoErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    uploadMenuPhoto(file, controller.signal)
      .then(
        (url) => {
          uploadedPhotoUrls.current.push(url);
          // Discarded meanwhile: the next save or discard deletes it.
          if (controller.signal.aborted) return;
          setEdit(
            (current) =>
              current && {
                ...current,
                draft: withFlavorImage(current.draft, key, url),
              },
          );
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setPhotoErrors((current) => ({
            ...current,
            [key]: photoUploadMessage(error),
          }));
        },
      )
      .finally(() => {
        setUploads((current) => {
          if (current.get(key) !== controller) return current;
          const next = new Map(current);
          next.delete(key);
          return next;
        });
      });
  }, [data, isPlaceholderData, change]);

  const photos = useMemo<PhotoUploads>(() => ({
    uploading: (key) => uploads.has(key),
    error: (key) => photoErrors[key],
    upload: uploadPhoto,
  }), [uploads, photoErrors, uploadPhoto]);
  const uploading = uploads.size > 0;

  const draft = edit?.draft ?? saved;
  if (data === undefined || draft === undefined) {
    return (
      <>
        <PageHeader />
        {isError ? (
          <Alert variant="destructive">
            <AlertTitle>No se pudo cargar el menú</AlertTitle>
            <AlertDescription>Recargá la página para reintentar.</AlertDescription>
          </Alert>
        ) : (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        )}
      </>
    );
  }
  const version = data.version;
  const savedContent = data.content;
  const shown = draft;

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!edit || isPlaceholderData || save.isPending || uploading) return;
    const content = fromDraft(edit.draft);
    if (!content) {
      setBadPrice(true);
      return;
    }
    // The uploaded photos this save leaves out of the menu: the ones it
    // shows now, and those uploaded for it.
    const replaced = [
      ...uploadedPhotos(savedContent),
      ...uploadedPhotoUrls.current,
    ];
    save.mutate(
      { content, version: edit.version },
      {
        onSuccess: () => {
          takeUploadedPhotos();
          setPhotoErrors({});
          deleteUnusedPhotos(replaced);
        },
      },
    );
  }

  const saveError =
    save.error instanceof ConvexError
      ? (save.error.data as SaveMenuError)
      : undefined;
  // Someone else saved since these changes started: saving them would undo
  // theirs, so `save` refuses.
  const conflict =
    (edit !== null && edit.version !== version && !save.isPending) ||
    saveError?.kind === "conflict";

  return (
    <>
      <PageHeader />

      {conflict ? (
        <Alert variant="destructive">
          <AlertTitle>Alguien guardó cambios en el menú mientras editabas</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-3">
            <span>
              Para no borrar los suyos, tus cambios no se pueden guardar.
              Descartalos para ver el menú como quedó, y volvé a hacerlos.
            </span>
            <Button type="button" variant="outline" size="sm" onClick={discard}>
              Descartar mis cambios
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <form onSubmit={onSubmit} className="flex flex-col gap-6">
        <fieldset
          disabled={isPlaceholderData || save.isPending}
          className="flex min-w-0 flex-col gap-6"
        >
          <BuffetCard
            buffet={shown.buffet}
            onChange={editors.buffet}
          />
          <DeferredItems>
            <RamenCard
              items={shown.ramen}
              onChange={editors.ramen}
            />
            <DishesCard
              items={shown.planchas}
              onChange={editors.planchas}
            />
            <BeveragesCard
              title="Bebidas"
              description="Las gaseosas, el agua, las limonadas y el té. Cada bebida tiene un precio para todos sus sabores."
              items={shown.beverages}
              photos={photos}
              onChange={editors.beverages}
            />
            <BeveragesCard
              title="Bebidas asiáticas"
              description="Van bajo su propio título. Si todas tienen el mismo precio, el menú dice «Todas a $…»."
              items={shown.asianBeverages}
              photos={photos}
              onChange={editors.asianBeverages}
            />
          </DeferredItems>
        </fieldset>

        <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-3 border-t bg-background/95 px-4 py-3 backdrop-blur">
          <Button
            type="submit"
            disabled={isPlaceholderData || !dirty || save.isPending || conflict || uploading}
          >
            {save.isPending
              ? "Guardando…"
              : uploading
                ? "Subiendo foto…"
                : "Guardar menú"}
          </Button>
          {dirty && !save.isPending ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                if (window.confirm("¿Descartar los cambios sin guardar?")) discard();
              }}
            >
              Descartar cambios
            </Button>
          ) : null}
          <SaveStatus
            dirty={dirty}
            saved={save.isSuccess}
            updatedAt={data.updatedAt}
            error={
              badPrice
                ? "Revisá los precios: van en pesos, sin centavos (25000 o 25.000)."
                : save.isError && saveError?.kind !== "conflict"
                  ? (saveError?.message ??
                    "No se pudo guardar. Revisá la conexión y probá de nuevo.")
                  : undefined
            }
          />
        </div>
      </form>
    </>
  );
}

function PageHeader() {
  const { isPrimary, site } = Route.useRouteContext();
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Menú</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Editá los precios, los platos y las bebidas. Marcá «Agotado» lo que hoy
        no se sirve para que aparezca tachado.{" "}
        {(isPrimary || site) && (
          <a
            href={isPrimary ? "/menu" : site ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4"
          >
            Ver el menú
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        )}
      </p>
    </div>
  );
}

function SaveStatus({
  dirty,
  saved,
  updatedAt,
  error,
}: {
  dirty: boolean;
  saved: boolean;
  updatedAt: number | null;
  error: string | undefined;
}) {
  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  }
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {dirty
        ? "Cambios sin guardar."
        : saved
          ? "Menú guardado."
          : updatedAt === null
            ? "Menú inicial. Todavía nadie lo cambió desde acá."
            : `Guardado por última vez el ${formatMoment(updatedAt)}.`}
    </p>
  );
}

/** `1733318400000` → `4/12/24, 10:20`, in the restaurant's time. */
function formatMoment(ms: number): string {
  return new Date(ms).toLocaleString("es-AR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Argentina/Buenos_Aires",
  });
}

/* --------------------------------------------------------------------------
 * Buffet
 * ------------------------------------------------------------------------ */

const BuffetCard = memo(function BuffetCard({
  buffet,
  onChange,
}: {
  buffet: MenuDraft["buffet"];
  onChange: (buffet: MenuDraft["buffet"]) => void;
}) {
  const idPrefix = useId();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tenedor libre y comida por peso</CardTitle>
        <CardDescription>
          Cada servicio es por kilo, tenedor libre o cerrado. El tenedor libre
          puede tener además un precio por kilo para llevar. Son solo los
          precios: los días que se toman reservas y el horario del pie del
          menú no cambian desde acá (para cerrar un día, usá Cierres).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          <DeferredItems initial={3}>
            {WEEKDAY_KEYS.map((day) => (
              <li key={day} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                <h3 className="text-sm font-semibold">{DAY_LABELS[day]}</h3>
                {SERVICES.map((service) => (
                  <SlotEditor
                    key={service}
                    id={`${idPrefix}-${day}-${service}`}
                    label={SERVICE_LABELS[service]}
                    slot={buffet[day][service]}
                    onChange={(slot) =>
                      onChange({
                        ...buffet,
                        [day]: { ...buffet[day], [service]: slot },
                      })
                    }
                  />
                ))}
              </li>
            ))}
          </DeferredItems>
        </ul>
      </CardContent>
    </Card>
  );
});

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
    <div className="grid gap-3 sm:grid-cols-[10rem_1fr_1fr] sm:items-start">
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
          <SelectTrigger id={`${id}-kind`} className="w-full">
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

/* --------------------------------------------------------------------------
 * Ramen and planchas
 * ------------------------------------------------------------------------ */

const RamenCard = memo(function RamenCard({
  items,
  onChange,
}: {
  items: DraftRamen[];
  onChange: (items: DraftRamen[]) => void;
}) {
  const idPrefix = useId();
  return (
    <ListCard
      title="Ramen"
      description="Cada uno, en individual y en combo."
      empty="No hay ramen: la sección no aparece en el menú."
      addLabel="Agregar ramen"
      count={items.length}
      onAdd={() => onChange([...items, newRamen()])}
    >
      {items.map((item, index) => {
        const id = `${idPrefix}-${item.key}`;
        const set = (next: Partial<DraftRamen>) =>
          onChange(replaceAt(items, index, { ...item, ...next }));
        return (
          <Row
            key={item.key}
            id={id}
            outOfStock={item.outOfStock}
            onOutOfStock={(outOfStock) => set({ outOfStock })}
            index={index}
            count={items.length}
            what={item.name || "este ramen"}
            onMove={(delta) => onChange(moveAt(items, index, delta))}
            onRemove={() => onChange(removeAt(items, index))}
          >
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem_8rem]">
              <NameField
                id={`${id}-name`}
                label="Nombre"
                value={item.name}
                onChange={(name) => set({ name })}
              />
              <AmountField
                id={`${id}-individual`}
                label="Individual"
                value={item.individual}
                onChange={(individual) => set({ individual })}
              />
              <AmountField
                id={`${id}-combo`}
                label="Combo"
                value={item.combo}
                onChange={(combo) => set({ combo })}
              />
            </div>
          </Row>
        );
      })}
    </ListCard>
  );
});

const DishesCard = memo(function DishesCard({
  items,
  onChange,
}: {
  items: DraftDish[];
  onChange: (items: DraftDish[]) => void;
}) {
  const idPrefix = useId();
  return (
    <ListCard
      title="Planchas"
      empty="No hay planchas: la sección no aparece en el menú."
      addLabel="Agregar plancha"
      count={items.length}
      onAdd={() => onChange([...items, newDish()])}
    >
      {items.map((item, index) => {
        const id = `${idPrefix}-${item.key}`;
        const set = (next: Partial<DraftDish>) =>
          onChange(replaceAt(items, index, { ...item, ...next }));
        return (
          <Row
            key={item.key}
            id={id}
            outOfStock={item.outOfStock}
            onOutOfStock={(outOfStock) => set({ outOfStock })}
            index={index}
            count={items.length}
            what={item.name || "esta plancha"}
            onMove={(delta) => onChange(moveAt(items, index, delta))}
            onRemove={() => onChange(removeAt(items, index))}
          >
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
              <NameField
                id={`${id}-name`}
                label="Nombre"
                value={item.name}
                onChange={(name) => set({ name })}
              />
              <AmountField
                id={`${id}-price`}
                label="Precio"
                value={item.price}
                onChange={(price) => set({ price })}
              />
            </div>
          </Row>
        );
      })}
    </ListCard>
  );
});

/* --------------------------------------------------------------------------
 * Drinks
 * ------------------------------------------------------------------------ */

const BeveragesCard = memo(function BeveragesCard({
  title,
  description,
  items,
  photos,
  onChange,
}: {
  title: string;
  description: string;
  items: DraftBeverage[];
  photos: PhotoUploads;
  onChange: (items: DraftBeverage[]) => void;
}) {
  const idPrefix = useId();
  return (
    <ListCard
      title={title}
      description={description}
      empty="No hay bebidas en esta lista."
      addLabel="Agregar bebida"
      count={items.length}
      onAdd={() => onChange([...items, newBeverage()])}
    >
      {items.map((item, index) => {
        const id = `${idPrefix}-${item.key}`;
        const set = (next: Partial<DraftBeverage>) =>
          onChange(replaceAt(items, index, { ...item, ...next }));
        return (
          <Row
            key={item.key}
            id={id}
            outOfStock={item.outOfStock}
            onOutOfStock={(outOfStock) => set({ outOfStock })}
            index={index}
            count={items.length}
            what={item.name || "esta bebida"}
            onMove={(delta) => onChange(moveAt(items, index, delta))}
            onRemove={() => onChange(removeAt(items, index))}
          >
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_8rem]">
              <NameField
                id={`${id}-name`}
                label="Nombre"
                value={item.name}
                onChange={(name) => set({ name })}
              />
              <NameField
                id={`${id}-zh`}
                label="En chino (opcional)"
                value={item.zh}
                required={false}
                lang="zh"
                onChange={(zh) => set({ zh })}
              />
              <AmountField
                id={`${id}-price`}
                label="Precio"
                value={item.price}
                onChange={(price) => set({ price })}
              />
            </div>
            <FlavorList
              id={id}
              flavors={item.flavors}
              photos={photos}
              onChange={(flavors) => set({ flavors })}
            />
          </Row>
        );
      })}
    </ListCard>
  );
});

/**
 * A drink's flavors. If any has a photo, /menu shows them all as photo
 * tiles (those without one get a placeholder); otherwise, as names.
 */
function FlavorList({
  id,
  flavors,
  photos,
  onChange,
}: {
  id: string;
  flavors: DraftFlavor[];
  photos: PhotoUploads;
  onChange: (flavors: DraftFlavor[]) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-xs font-medium text-muted-foreground">
        Sabores{flavors.length > 0 ? ` (${flavors.length})` : ""}
      </h4>
      {flavors.length > 0 ? (
        <ul className="flex flex-col divide-y rounded-md border">
          {flavors.map((flavor, index) => {
            const flavorId = `${id}-${flavor.key}`;
            const set = (next: Partial<DraftFlavor>) =>
              onChange(replaceAt(flavors, index, { ...flavor, ...next }));
            const photoError = photos.error(flavor.key);
            const what = flavor.name || "este sabor";
            return (
              <li
                key={flavor.key}
                className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2 p-2"
              >
                <PhotoThumb
                  value={flavor.image}
                  name={flavor.name}
                  uploading={photos.uploading(flavor.key)}
                  className="sm:row-span-2"
                />
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    aria-label="Sabor"
                    placeholder="Sabor"
                    required
                    maxLength={MENU_NAME_MAX_LENGTH}
                    value={flavor.name}
                    onChange={(event) => set({ name: event.target.value })}
                    className="sm:w-48"
                  />
                  <Input
                    aria-label="Sabor en chino (opcional)"
                    placeholder="En chino (opcional)"
                    lang="zh"
                    maxLength={MENU_NAME_MAX_LENGTH}
                    value={flavor.zh}
                    onChange={(event) => set({ zh: event.target.value })}
                    className="sm:w-40"
                  />
                </div>
                <div className="col-span-2 flex flex-col gap-2 sm:col-span-1 sm:col-start-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <PhotoField
                    value={flavor.image}
                    what={what}
                    uploading={photos.uploading(flavor.key)}
                    onRemove={() => set({ image: "" })}
                    onUpload={(file) => photos.upload(flavor.key, file)}
                  />
                  <div className="flex items-center justify-between gap-3 sm:ml-auto">
                    <OutOfStockSwitch
                      id={`${flavorId}-out`}
                      checked={flavor.outOfStock}
                      onChange={(outOfStock) => set({ outOfStock })}
                    />
                    <RowActions
                      index={index}
                      count={flavors.length}
                      what={what}
                      onMove={(delta) => onChange(moveAt(flavors, index, delta))}
                      onRemove={() => onChange(removeAt(flavors, index))}
                    />
                  </div>
                </div>
                {photoError ? (
                  <p role="alert" className="col-span-2 text-sm text-destructive">
                    {photoError}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...flavors, newFlavor()])}
        >
          <Plus aria-hidden="true" />
          Agregar sabor
        </Button>
      </div>
    </div>
  );
}

const PHOTO_THUMB = "size-18 shrink-0 rounded-md border";

/**
 * A flavor's photo, as tall as the two lines of its row, so the staff see at
 * a glance which one it has and notice a wrong one: nothing names a photo,
 * the picture is all there is to tell it by. Clicking it shows the photo
 * large.
 */
function PhotoThumb({
  value,
  name,
  uploading,
  className,
}: {
  /** The photo's URL or path, or empty for none. */
  value: string;
  /** The flavor's name, for the button's label and the dialog's title. */
  name: string;
  uploading: boolean;
  className?: string;
}) {
  const what = name || "este sabor";
  if (uploading) {
    return (
      <span className={cn(PHOTO_THUMB, "flex items-center justify-center", className)}>
        <Loader2
          className="size-5 animate-spin text-muted-foreground"
          aria-hidden="true"
        />
      </span>
    );
  }
  if (!value) {
    return (
      <span className={cn(PHOTO_THUMB, "border-dashed", className)} aria-hidden="true" />
    );
  }
  return (
    <Dialog>
      <DialogTrigger
        aria-label={`Ver grande la foto de ${what}`}
        className={cn(
          PHOTO_THUMB,
          "cursor-zoom-in overflow-hidden bg-white transition-colors outline-none hover:border-ring focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
          className,
        )}
      >
        <img
          src={value}
          alt=""
          loading="lazy"
          width={72}
          height={72}
          className="size-full object-contain"
        />
      </DialogTrigger>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>{name || "Sabor sin nombre"}</DialogTitle>
        </DialogHeader>
        <img
          src={value}
          alt={`Foto de ${what}`}
          width={320}
          height={320}
          // On a phone held sideways the dialog must not be taller than the
          // screen: it is fixed, so what sticks out can't be scrolled to.
          className="aspect-square max-h-[calc(100dvh-8rem)] w-full rounded-md border bg-white object-contain"
        />
      </DialogContent>
    </Dialog>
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

/* --------------------------------------------------------------------------
 * Building blocks
 * ------------------------------------------------------------------------ */

function ListCard({
  title,
  description,
  empty,
  addLabel,
  count,
  onAdd,
  children,
}: {
  title: string;
  description?: string;
  empty: string;
  addLabel: string;
  count: number;
  onAdd: () => void;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {count === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ul className="flex flex-col gap-3">{children}</ul>
        )}
        <div>
          <Button type="button" variant="outline" size="sm" onClick={onAdd}>
            <Plus aria-hidden="true" />
            {addLabel}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** One item of a list: its fields, then "Agotado" and the buttons to move or remove it. */
function Row({
  id,
  outOfStock,
  onOutOfStock,
  index,
  count,
  what,
  onMove,
  onRemove,
  children,
}: {
  id: string;
  outOfStock: boolean;
  onOutOfStock: (outOfStock: boolean) => void;
  index: number;
  count: number;
  what: string;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 rounded-lg border p-3">
      {children}
      <div className="flex items-center justify-between gap-3">
        <OutOfStockSwitch
          id={`${id}-out`}
          checked={outOfStock}
          onChange={onOutOfStock}
        />
        <RowActions
          index={index}
          count={count}
          what={what}
          onMove={onMove}
          onRemove={onRemove}
        />
      </div>
    </li>
  );
}

function RowActions({
  index,
  count,
  what,
  onMove,
  onRemove,
}: {
  index: number;
  count: number;
  /** Names the item in the buttons' labels. */
  what: string;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Subir ${what}`}
        disabled={index === 0}
        onClick={() => onMove(-1)}
      >
        <ArrowUp />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Bajar ${what}`}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        <ArrowDown />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Quitar ${what}`}
        className="text-destructive hover:text-destructive"
        onClick={onRemove}
      >
        <Trash2 />
      </Button>
    </div>
  );
}

function OutOfStockSwitch({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Field orientation="horizontal" className="w-auto">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <FieldLabel htmlFor={id} className="font-normal">
        Agotado
      </FieldLabel>
    </Field>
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
          pattern={AMOUNT_PATTERN}
          title={AMOUNT_TITLE}
          autoComplete="off"
          className="pl-6 tabular-nums"
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </Field>
  );
}

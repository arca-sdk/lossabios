import { useMemo, useRef, useState } from "react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, useBlocker } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { ConvexError } from "convex/values";

import { api } from "../../convex/_generated/api";
import type { SaveMenuError } from "../../convex/menu";
import { uploadedPhotos } from "../../convex/lib/menu";
import { MenuBrowser } from "@/components/menu-browser";
import { MenuItemEditor } from "@/components/menu-item-editor";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { adminTabQuery } from "@/lib/admin-tab-query";
import { fromDraft, toDraft, type MenuDraft } from "@/lib/menu-draft";
import type { Selection } from "@/lib/menu-items";
import { deleteUnusedPhotos } from "@/lib/menu-photo-upload";

export const Route = createFileRoute("/admin/_authed/_admin/menu")({
  component: MenuEditorPage,
});

type VersionedDraft = { draft: MenuDraft; version: number };

function MenuEditorPage() {
  const { isPrimary, site, initialPage } = Route.useRouteContext();
  const { isAuthenticated } = useConvexAuth();
  const { data, isError, isPlaceholderData } = useQuery({
    ...adminTabQuery(api.menu.forStaff, isAuthenticated ? {} : "skip"),
    placeholderData: initialPage?.kind === "menu" ? initialPage.data : undefined,
  });

  // One draft across all tabs and search results. Pin the version when an
  // editor opens, even if someone else saves before the staff tap "Listo".
  const [edit, setEdit] = useState<VersionedDraft | null>(null);
  const [editor, setEditor] = useState<(VersionedDraft & { target: Selection }) | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [badPrice, setBadPrice] = useState(false);
  const uploadedPhotoUrls = useRef<string[]>([]);
  const saveMenu = useConvexMutation(api.menu.save);
  const save = useMutation({
    mutationFn: saveMenu,
    onSuccess: () => setEdit(null),
  });

  const dirty = edit !== null || editor !== null;
  useBlocker({
    shouldBlockFn: () =>
      !window.confirm("Tenés cambios sin guardar en el menú. ¿Salir sin guardarlos?"),
    enableBeforeUnload: dirty,
    disabled: !dirty,
  });

  // Restoring the saved menu also gives it fresh row keys, so controls
  // opened on the discarded draft close even when the version hasn't changed.
  const draft = useMemo(
    () => edit?.draft ?? (data ? toDraft(data.content) : undefined),
    [edit, data],
  );
  if (data === undefined || draft === undefined) {
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">Menú</h1>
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
  const version = edit?.version ?? data.version;
  const savedContent = data.content;

  function change(next: MenuDraft, baseVersion = version) {
    save.reset();
    setBadPrice(false);
    setEdit({ draft: next, version: baseVersion });
  }

  function discard() {
    deleteUnusedPhotos(uploadedPhotoUrls.current);
    uploadedPhotoUrls.current = [];
    save.reset();
    setBadPrice(false);
    setEdit(null);
  }

  function saveDraft() {
    if (!edit || editor || isPlaceholderData || save.isPending || conflict) return;
    const content = fromDraft(edit.draft);
    if (!content) {
      setBadPrice(true);
      return;
    }
    const replaced = [...uploadedPhotos(savedContent), ...uploadedPhotoUrls.current];
    save.mutate(
      { content, version: edit.version },
      {
        onSuccess: () => {
          uploadedPhotoUrls.current = [];
          deleteUnusedPhotos(replaced);
        },
      },
    );
  }

  const saveError =
    save.error instanceof ConvexError ? (save.error.data as SaveMenuError) : undefined;
  const conflict = (version !== data.version && !save.isPending) || saveError?.kind === "conflict";

  return (
    <>
      <MenuBrowser
        draft={draft}
        publicUrl={isPrimary ? "/menu" : site}
        primary={isPrimary}
        disabled={isPlaceholderData || save.isPending}
        expanded={expanded}
        onExpand={setExpanded}
        onEdit={(target) => setEditor({ draft, version, target })}
        onChange={change}
      />
      {editor && (
        <MenuItemEditor
          draft={editor.draft}
          target={editor.target}
          onCancel={() => setEditor(null)}
          onApply={(next, uploaded) => {
            if (uploaded) uploadedPhotoUrls.current.push(uploaded);
            const { target } = editor;
            if (target.section !== "buffet" && "flavors" in target.item) {
              setExpanded(target.item.key);
            }
            change(next, editor.version);
            setEditor(null);
          }}
        />
      )}

      {conflict ? (
        <Alert variant="destructive" className="sticky bottom-0 z-20 bg-background">
          <AlertTitle>Alguien guardó cambios en el menú mientras editabas</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-3">
            <span>
              Para no borrar los suyos, tus cambios no se pueden guardar. Descartalos para ver el
              menú como quedó, y volvé a hacerlos.
            </span>
            <Button type="button" variant="outline" size="sm" onClick={discard}>
              Descartar mis cambios
            </Button>
          </AlertDescription>
        </Alert>
      ) : edit ? (
        <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur">
          <SaveStatus
            dirty
            saved={false}
            updatedAt={data.updatedAt}
            error={
              badPrice
                ? "Revisá los precios: van en pesos, sin centavos (25000 o 25.000)."
                : save.isError
                  ? (saveError?.message ??
                    "No se pudo guardar. Revisá la conexión y probá de nuevo.")
                  : undefined
            }
          />
          <div className="ml-auto flex gap-1">
            <Button
              variant="ghost"
              disabled={save.isPending}
              className="h-10"
              onClick={() => {
                if (window.confirm("¿Descartar los cambios sin guardar?")) discard();
              }}
            >
              Descartar
            </Button>
            <Button
              disabled={isPlaceholderData || save.isPending}
              className="h-10 bg-[#735332] text-white hover:bg-[#5a4026]"
              onClick={saveDraft}
            >
              {save.isPending ? "Guardando…" : "Guardar menú"}
            </Button>
          </div>
        </div>
      ) : (
        <SaveStatus
          dirty={false}
          saved={save.isSuccess}
          updatedAt={data.updatedAt}
          error={undefined}
        />
      )}
    </>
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
    <p role="status" className="text-xs text-muted-foreground">
      {dirty
        ? "Sin guardar"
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

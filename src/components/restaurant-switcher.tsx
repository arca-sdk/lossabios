import { useState } from "react";
import { useOrganizationList, useUser } from "@clerk/tanstack-react-start";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Plus, Search, Store } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { listRestaurants } from "#/server/functions";

export function useRestaurants(userId: string, enabled: boolean, pickerOrgId?: string) {
  // Listing can claim pending memberships. Only check on entry or explicit retry.
  return useQuery({
    queryKey: ["restaurants", userId, pickerOrgId],
    queryFn: () => listRestaurants(),
    enabled,
    networkMode: "always",
    // Reopening the picker shouldn't repeat a successful directory scan.
    // Leave partial results and failures immediately retryable.
    staleTime: ({ state }) =>
      pickerOrgId && state.status === "success" && state.data?.incomplete === false ? 10_000 : 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

// Leave the current Convex client and pending writes behind before switching
// Clerk sessions. Pass the choice once, within this tab and account only.
function switchRestaurant(userId: string, orgId: string, id: string, setup = false) {
  try {
    sessionStorage.setItem(`switch:${userId}:${orgId}`, JSON.stringify({ id, setup }));
  } catch {
    // Storage disabled. The full picker still works.
    window.location.assign("/admin/business");
    return;
  }
  window.location.assign("/admin/business#switch");
}

export function takeRestaurantChoice(userId: string, orgId: string | null) {
  if (!orgId || window.location.hash !== "#switch") return;
  const key = `switch:${userId}:${orgId}`;
  try {
    const value = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if (!value) return;
    const { id, setup } = JSON.parse(value);
    if (typeof id === "string" && typeof setup === "boolean") return { id, setup };
  } catch {
    // Fall back to choosing manually.
  }
}

export function CreateOrganizationDialog({
  onCreated,
  onFailure,
  disabled,
  inMenu,
}: {
  onCreated: (id: string) => void;
  onFailure: () => void;
  disabled?: boolean;
  inMenu?: boolean;
}) {
  const { user } = useUser();
  const { createOrganization } = useOrganizationList();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!user?.createOrganizationEnabled || !createOrganization) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (creating) return;
        setFailed(false);
        setOpen(next);
      }}
    >
      <DialogTrigger
        disabled={disabled}
        render={
          <Button
            variant={inMenu ? "ghost" : "default"}
            className={inMenu ? "h-10 w-full justify-start gap-2" : "w-full"}
          />
        }
      >
        <Plus aria-hidden="true" />
        Crear organización
      </DialogTrigger>
      <DialogContent showCloseButton={!creating}>
        <DialogHeader>
          <DialogTitle>Crear organización</DialogTitle>
          <DialogDescription>
            Vas a crear una organización independiente para el nuevo restaurante.
            Tendrá su propio equipo, menú y reservas.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
            if (!name || creating) return;
            setCreating(true);
            setFailed(false);
            try {
              const org = await createOrganization({ name });
              setOpen(false);
              onCreated(org.id);
            } catch {
              setFailed(true);
              onFailure();
            } finally {
              setCreating(false);
            }
          }}
        >
          <label className="block space-y-2">
            <span className="font-medium">Nombre de la organización</span>
            <Input
              required
              name="name"
              maxLength={80}
              placeholder="Ej. La Esquina S.R.L."
              disabled={creating}
            />
          </label>
          {failed && (
            <p role="alert" className="text-destructive">
              No se pudo crear la organización. Revisá la lista antes de reintentar.
            </p>
          )}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={creating} />}>
              Cancelar
            </DialogClose>
            <Button type="submit" disabled={creating}>
              {creating ? "Creando…" : "Crear organización"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RestaurantSwitcher({
  userId,
  orgId,
  name,
}: {
  userId: string;
  orgId: string;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { data, isError, isFetching, refetch } = useRestaurants(userId, open, orgId);
  const restaurants = data?.restaurants ?? [];
  const filter = restaurants.length > 1 ? search.trim().toLocaleLowerCase("es") : "";
  const matches = restaurants.filter((restaurant) =>
    restaurant.name.toLocaleLowerCase("es").includes(filter),
  );

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setSearch("");
      }}
    >
      <PopoverTrigger
        aria-label={`Cambiar de restaurante. Actual: ${name}`}
        className="flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted aria-expanded:bg-muted"
      >
        <Store className="size-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{name}</span>
        <span className="text-xs text-muted-foreground">Cambiar</span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        className="max-h-(--available-height) w-80 max-w-[calc(100vw-2rem)] gap-0 overflow-y-auto p-1"
      >
        <PopoverTitle className="sr-only">Cambiar de restaurante</PopoverTitle>
        {restaurants.length > 1 && (
          <div className="flex items-center gap-2 border-b px-2.5 py-2">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              aria-label="Buscar restaurante"
              placeholder="Buscar restaurante…"
              className="min-w-0 flex-1 py-1 text-base outline-none placeholder:text-muted-foreground md:text-sm"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        )}
        <div className="max-h-64 shrink-0 overflow-y-auto py-1">
          {matches.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              aria-current={id === orgId}
              className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-muted focus-visible:bg-muted aria-current:bg-muted"
              onClick={() => {
                if (id === orgId) setOpen(false);
                else switchRestaurant(userId, orgId, id);
              }}
            >
              <Store className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="flex-1 wrap-anywhere">{name}</span>
              {id === orgId && <Check className="size-4 shrink-0" aria-hidden="true" />}
            </button>
          ))}
          {isFetching && !data && <p role="status" className="p-2">Buscando restaurantes…</p>}
          {data && !matches.length && <p className="p-2 text-muted-foreground">Sin resultados</p>}
          {(isError || data?.incomplete) && (
            <div className="space-y-2 p-2">
              <p role="alert">No se pudieron revisar todos los restaurantes.</p>
              <Button variant="outline" disabled={isFetching} onClick={() => void refetch()}>
                Reintentar
              </Button>
            </div>
          )}
        </div>
        <div className="border-t pt-1 empty:hidden">
          <CreateOrganizationDialog
            inMenu
            disabled={!data && !isError}
            onCreated={(id) => switchRestaurant(userId, orgId, id, true)}
            onFailure={() => void refetch()}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

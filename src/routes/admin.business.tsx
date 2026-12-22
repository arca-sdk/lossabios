import { useCallback, useEffect, useRef, useState } from "react";
import { SignOutButton, useOrganizationList, useUser } from "@clerk/tanstack-react-start";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { ArrowRight, Check, Store } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { getAuthState, listRestaurants } from "#/server/functions";

/** Both the first sign-in and the switcher in the admin header land here. */
export const Route = createFileRoute("/admin/business")({
  beforeLoad: async () => {
    const { userId, orgId, hasAccess } = await getAuthState();
    if (!userId) throw redirect({ href: "/admin/sign-in" });
    return { userId, orgId, hasAccess };
  },
  component: BusinessPage,
});

function BusinessPage() {
  const { userId, orgId, hasAccess } = Route.useRouteContext();
  const { user } = useUser();
  const { isLoaded, setActive, createOrganization } = useOrganizationList();
  // Check on entry and on explicit retries only. The server may claim pending
  // memberships, so never run this on link preload or when a tab gains focus.
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["restaurants", userId],
    queryFn: () => listRestaurants(),
    enabled: isLoaded,
    networkMode: "always",
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [creating, setCreating] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const [checked, setChecked] = useState(false);
  const [entering, setEntering] = useState<string>();
  const [failed, setFailed] = useState(false);
  const enter = useCallback(
    async (id: string, setup = false) => {
      if (!setActive) return;
      setEntering(id);
      setFailed(false);
      try {
        if (id !== orgId) await setActive({ organization: id });
        // Start with fresh route permissions, Convex subscriptions and query
        // caches. No draft or result from the previous restaurant can survive.
        window.location.replace(setup ? "/admin/restaurant" : "/admin");
      } catch {
        if (setup) void refetch();
        setEntering(undefined);
        setFailed(true);
      }
    },
    [orgId, setActive, refetch],
  );

  const restaurants = data?.restaurants ?? [];
  const incomplete = isError || data?.incomplete;
  const onlyChoice =
    !orgId && !incomplete && restaurants.length === 1 ? restaurants[0].id : undefined;
  const tried = useRef(false);
  useEffect(() => {
    if (!onlyChoice || !isLoaded || tried.current) return;
    tried.current = true;
    void enter(onlyChoice);
  }, [onlyChoice, isLoaded, enter]);

  if (!isLoaded || (!data && !isError) || (onlyChoice && !failed)) {
    return (
      <p role="status" className="py-16 text-center text-sm">
        Abriendo el restaurante…
      </p>
    );
  }

  const waiting = restaurants.length === 0 && !incomplete;
  const canCreate = user?.createOrganizationEnabled && !!createOrganization;
  return (
    <main className="mx-auto flex max-w-sm flex-col items-center gap-4 px-4 py-16 text-center">
      <Store aria-hidden="true" className="size-6 text-muted-foreground" />
      <h1 className="text-xl font-semibold tracking-tight">
        {waiting
          ? canCreate
            ? "Empezá con tu restaurante"
            : "Todavía no estás en el equipo"
          : "Elegí un restaurante"}
      </h1>
      {waiting ? (
        <p className="text-sm text-muted-foreground">
          {canCreate && "Creá tu restaurante o sumate a un equipo existente. "}
          Pedile a quien administra el restaurante que te agregue desde Equipo
          {user?.primaryEmailAddress && (
            <>
              {" "}
              con este email:{" "}
              <strong className="text-foreground">{user.primaryEmailAddress.emailAddress}</strong>
            </>
          )}
          .
        </p>
      ) : null}
      {restaurants.map(({ id, name }) => (
        <button
          key={id}
          aria-current={id === orgId}
          type="button"
          disabled={!!entering || creating}
          onClick={() => void enter(id)}
          className="flex min-h-14 w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium hover:bg-muted disabled:opacity-60"
        >
          <span className="min-w-0 flex-1 wrap-anywhere">{name}</span>
          {entering === id ? (
            "Abriendo…"
          ) : id === orgId ? (
            <span className="flex items-center gap-1 text-muted-foreground">
              <Check className="size-4" /> Actual
            </span>
          ) : (
            <ArrowRight className="size-4" />
          )}
        </button>
      ))}
      {canCreate && createOrganization && (
        <form
          className="w-full space-y-3 rounded-xl border p-4 text-left text-sm"
          onSubmit={async (event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
            if (!name || creating || entering) return;
            setCreating(true);
            setCreateFailed(false);
            try {
              const org = await createOrganization({ name });
              await enter(org.id, true);
            } catch {
              setCreateFailed(true);
              void refetch();
            } finally {
              setCreating(false);
            }
          }}
        >
          <label className="block space-y-2">
            <span className="font-medium">Nombre del nuevo restaurante</span>
            <Input required name="name" maxLength={80} placeholder="Ej. Norte" />
          </label>
          <Button className="w-full" type="submit" disabled={creating || !!entering}>
            {creating ? "Creando…" : "Crear restaurante"}
          </Button>
          {createFailed && (
            <p role="alert" className="text-destructive">
              No se pudo crear el restaurante. Revisá la lista antes de reintentar.
            </p>
          )}
        </form>
      )}
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          No se pudo abrir el restaurante. Probá de nuevo.
        </p>
      )}
      {incomplete ? (
        <p role="alert" className="text-sm text-destructive">
          No se pudieron revisar todos los restaurantes.
        </p>
      ) : waiting && checked && !isFetching ? (
        <p role="status" className="text-sm text-muted-foreground">
          Todavía no te agregaron. Probá de nuevo en un rato.
        </p>
      ) : null}
      <div className="flex flex-wrap justify-center gap-2">
        {(waiting || incomplete) && (
          <Button
            onClick={() => {
              setChecked(true);
              void refetch();
            }}
            disabled={isFetching || !!entering}
          >
            {isFetching ? "Revisando…" : waiting ? "Ya me agregaron" : "Reintentar"}
          </Button>
        )}
        {hasAccess && !restaurants.some((r) => r.id === orgId) && (
          <a className="text-sm underline" href="/admin">
            Volver al panel
          </a>
        )}
        <SignOutButton>
          <Button variant="outline" disabled={!!entering || creating}>
            Entrar con otra cuenta
          </Button>
        </SignOutButton>
      </div>
    </main>
  );
}

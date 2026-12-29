import { useLayoutEffect, useState } from "react";
import { UserButton, useAuth, useOrganization } from "@clerk/tanstack-react-start";
import { useQueries, useQuery } from "@tanstack/react-query";
import { ClientOnly, Link, Outlet, createFileRoute, useLocation } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { CalendarOff, Megaphone } from "lucide-react";

import { AdminConnectionBanner } from "@/components/admin-connection-banner";
import { RestaurantSwitcher } from "@/components/restaurant-switcher";
import { adminTabQuery } from "@/lib/admin-tab-query";
import { inChristmasSeason } from "@/lib/christmas-season";
import { restaurantAccess } from "@/lib/restaurant-access";
import { useRestaurantToday } from "@/lib/restaurant-day";
import { api } from "../../convex/_generated/api";

/**
 * Pathless layout for the admin pages: the title bar with the navigation and
 * the account menu.
 */
export const Route = createFileRoute("/admin/_authed/_admin")({
  head: ({ match }) => ({
    meta: [{ title: match.context.isPrimary ? "Admin · Los Sabios" : match.context.restaurantName ?? "Panel del restaurante" }],
  }),
  component: AdminShell,
});

const navLinks = [
  { to: "/admin", label: "Reservas" },
  { to: "/admin/cierres", label: "Cierres y avisos" },
  { to: "/admin/navidad", label: "Navidad" },
  { to: "/admin/menu", label: "Menú" },
] as const;

/** Where the owner adds and removes the staff; only admins see it. */
const teamLink = { to: "/admin/members/$", label: "Equipo" } as const;

const navLinkClass =
  "rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-muted data-[status=active]:text-foreground";

function AdminShell() {
  const { isAdmin, orgId, userId, isPrimary, site, liveSession } = Route.useRouteContext();
  const auth = useAuth();
  const { organization } = useOrganization();
  const { isAuthenticated, isLoading, isRefreshing } = useConvexAuth();
  const sameSession = auth.userId === userId && auth.orgId === orgId;
  const ready =
    auth.isLoaded &&
    sameSession &&
    isAuthenticated &&
    !isRefreshing &&
    (auth.orgRole === "org:admin") === isAdmin;
  const { data: access, isSuccess } = useQuery(
    adminTabQuery(api.access.adminAccess, ready ? {} : "skip"),
  );
  const live =
    ready && isSuccess && access?.orgId === orgId && (access.role === "admin") === isAdmin;

  // Outside the season, start the uncapped order list only on intent or a
  // visit (including a direct link or Back). Keep it for quick return visits.
  const path = useLocation({ select: (location) => location.pathname.replace(/\/$/, "") });
  const viewingOrders = path === "/admin/navidad";
  const notices = path === "/admin/avisos";
  const [ordersRequested, setOrdersRequested] = useState(viewingOrders);
  useLayoutEffect(() => {
    if (viewingOrders) setOrdersRequested(true);
  }, [viewingOrders]);
  const warmOrders = () => setOrdersRequested(true);

  // Share only this mounted session with the guard, before the links preload.
  // The server's page snapshot belongs to the initial document alone.
  useLayoutEffect(() => {
    if (!live) return;
    liveSession.current = {
      userId,
      orgId,
      ...restaurantAccess(access),
      initialPage: undefined,
    };
    return () => {
      liveSession.current = null;
    };
  }, [liveSession, live, userId, orgId, access]);

  // A session change outside the picker must never leave the old forms
  // available with the new organization's credentials.
  const clerkChanged = auth.isLoaded && (!sameSession || (isAdmin && auth.orgRole !== "org:admin"));
  const lostAccess = ready && isSuccess &&
    (access?.orgId !== orgId || (isAdmin && access.role !== "admin"));
  if (clerkChanged || lostAccess) {
    return (
      <div className="py-16 text-center">
        Cambió tu sesión.{" "}
        <a href="/admin" className="underline">
          Volver al panel
        </a>
      </div>
    );
  }
  // A rejected token will never start a "skip" query. A reconnect or
  // background refresh, on the other hand, must preserve the current draft.
  if (auth.isLoaded && !isLoading && !isAuthenticated) {
    return (
      <div className="py-16 text-center" role="alert">
        No se pudo verificar tu sesión.{" "}
        <button type="button" className="underline" onClick={() => window.location.reload()}>
          Volver a intentar
        </button>
      </div>
    );
  }
  const links = [
    ...navLinks,
    ...(isAdmin ? [teamLink, { to: "/admin/integrations", label: "Integraciones" } as const] : []),
    ...(isAdmin && !isPrimary ? [{ to: "/admin/restaurant", label: "Sitio" } as const] : []),
  ];

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-4">
      {live && (
        <AdminTabQueries isAdmin={isAdmin} isPrimary={isPrimary} ordersRequested={ordersRequested} />
      )}
      <header className="flex flex-col gap-3 border-b py-3">
        <div className="flex items-center justify-between gap-3">
          <RestaurantSwitcher
            userId={userId}
            orgId={orgId}
            name={organization?.name ?? "Restaurante"}
          />
          <UserButton />
        </div>
        {/* Scrolls sideways when the links don't fit a phone's width. */}
        <nav className="flex min-w-0 items-center gap-1 overflow-x-auto text-sm whitespace-nowrap">
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to === "/admin/cierres" && notices ? "/admin/avisos" : link.to}
              preload={live ? "render" : false}
              onPointerEnter={link.to === "/admin/navidad" ? warmOrders : undefined}
              onTouchStart={link.to === "/admin/navidad" ? warmOrders : undefined}
              onFocus={link.to === "/admin/navidad" ? warmOrders : undefined}
              // "Reservas" is /admin itself; without `exact` it would stay
              // highlighted on every admin page. Its views differ only in
              // the search (`?dia=`), which mustn't unhighlight it.
              activeOptions={{
                exact: link.to === "/admin",
                includeSearch: false,
              }}
              className={navLinkClass}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        {!isPrimary && (
          <p className="text-xs text-muted-foreground">
            {site ? (
              <a href={site} className="underline" target="_blank" rel="noreferrer">
                Ver sitio · {site}
              </a>
            ) : isAdmin ? (
              <Link to="/admin/restaurant" className="underline">Configurar y publicar el sitio</Link>
            ) : "El sitio de este restaurante todavía no está publicado."}
          </p>
        )}
      </header>
      <ClientOnly>
        <AdminConnectionBanner />
      </ClientOnly>
      <main className="flex flex-1 flex-col gap-6 py-8">
        {(path === "/admin/cierres" || notices) && <ClosureTabs />}
        <Outlet />
      </main>
    </div>
  );
}

/** Keep both tabs addressable, including links from a reservation or a bookmark. */
function ClosureTabs() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Cierres y avisos</h1>
      <nav
        aria-label="Cierres y avisos"
        className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-sm font-medium"
      >
        {[
          { to: "/admin/cierres", label: "Cierres", icon: CalendarOff },
          { to: "/admin/avisos", label: "Avisos", icon: Megaphone },
        ].map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            activeOptions={{ includeSearch: false }}
            className="flex min-h-10 items-center justify-center gap-2 rounded-lg text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-background data-[status=active]:text-foreground data-[status=active]:shadow-sm"
          >
            <Icon aria-hidden="true" className="size-4" />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** Warm the same live queries the tabs read, without mounting their forms. */
function AdminTabQueries({
  isAdmin,
  isPrimary,
  ordersRequested,
}: {
  isAdmin: boolean;
  isPrimary: boolean;
  ordersRequested: boolean;
}) {
  const from = useRestaurantToday();
  useQueries({
    queries: [
      adminTabQuery(api.reservations.listUpcoming, { from }),
      adminTabQuery(api.bookingClosures.list, { from }),
      ...(ordersRequested || inChristmasSeason(from) ? [adminTabQuery(api.christmasOrders.list, {})] : []),
      adminTabQuery(api.menu.forStaff, {}),
      adminTabQuery(api.notices.list, { from }),
      ...(isAdmin ? [adminTabQuery(api.integrations.settings, {})] : []),
      ...(isAdmin && !isPrimary ? [adminTabQuery(api.restaurants.forStaff, {})] : []),
    ],
    // The visible tab observes its own data. Background updates need no render here.
    combine: () => null,
  });
  return null;
}

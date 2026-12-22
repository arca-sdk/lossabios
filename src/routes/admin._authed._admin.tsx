import { Link, Outlet, createFileRoute } from "@tanstack/react-router";
import { ChevronsUpDown, Store } from "lucide-react";
import { UserButton, useAuth, useOrganization } from "@clerk/tanstack-react-start";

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
  { to: "/admin/cierres", label: "Cierres" },
  { to: "/admin/navidad", label: "Navidad" },
  { to: "/admin/menu", label: "Menú" },
  { to: "/admin/avisos", label: "Avisos" },
] as const;

/** Where the owner adds and removes the staff; only admins see it. */
const teamLink = { to: "/admin/members/$", label: "Equipo" } as const;

const navLinkClass =
  "rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-muted data-[status=active]:text-foreground";

function AdminShell() {
  const { isAdmin, orgId, userId, isPrimary, site } = Route.useRouteContext();
  const auth = useAuth();
  const { organization } = useOrganization();
  // A session change outside the picker must never leave the old forms
  // available with the new organization's credentials.
  if (auth.isLoaded && (auth.orgId !== orgId || auth.userId !== userId)) {
    return (
      <div className="py-16 text-center">
        Cambió tu sesión.{" "}
        <a href="/admin" className="underline">
          Volver al panel
        </a>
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
      <header className="flex flex-col gap-3 border-b py-3">
        <div className="flex items-center justify-between gap-3">
          {/* Leave the old Convex client (including pending mutations) before changing Clerk sessions. */}
          <Link
            to="/admin/business"
            reloadDocument
            className="flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            <Store className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{organization?.name ?? "Restaurante"}</span>
            <span className="text-xs text-muted-foreground">
              Cambiar<span className="sr-only"> de restaurante</span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
          <UserButton />
        </div>
        {/* Scrolls sideways when the links don't fit a phone's width. */}
        <nav className="flex min-w-0 items-center gap-1 overflow-x-auto text-sm whitespace-nowrap">
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to}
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
      <main className="flex flex-1 flex-col gap-6 py-8">
        <Outlet />
      </main>
    </div>
  );
}

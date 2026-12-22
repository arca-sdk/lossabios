import { Link, Outlet, createFileRoute } from "@tanstack/react-router";
import { UserButton } from "@clerk/tanstack-react-start";

/**
 * Pathless layout for the admin pages: the title bar with the navigation and
 * the account menu.
 */
export const Route = createFileRoute("/admin/_authed/_admin")({
  component: AdminShell,
});

const navLinks = [
  { to: "/admin", label: "Reservas" },
  { to: "/admin/cierres", label: "Cierres" },
  { to: "/admin/navidad", label: "Navidad" },
  { to: "/admin/menu", label: "Menú" },
  { to: "/admin/avisos", label: "Avisos" },
  { to: "/admin/opiniones", label: "Opiniones" },
] as const;

/** Where the owner adds and removes the staff; only admins see it. */
const teamLink = { to: "/admin/members/$", label: "Equipo" } as const;

const navLinkClass =
  "rounded-md px-3 py-1.5 text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-muted data-[status=active]:text-foreground";

function AdminShell() {
  const { isAdmin } = Route.useRouteContext();
  const links = isAdmin ? [...navLinks, teamLink] : navLinks;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-4">
      <header className="flex items-center justify-between gap-4 border-b py-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/admin"
            className="hidden text-base font-semibold tracking-tight whitespace-nowrap sm:block"
          >
            Los Sabios · Admin
          </Link>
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
        </div>
        <UserButton />
      </header>
      <main className="flex flex-1 flex-col gap-6 py-8">
        <Outlet />
      </main>
    </div>
  );
}

import { createFileRoute } from "@tanstack/react-router";

import { AdminNotices } from "@/components/admin-notices";
import { useRestaurantToday } from "@/lib/restaurant-day";

export const Route = createFileRoute("/admin/_authed/_admin/avisos")({
  component: NoticesPage,
});

function NoticesPage() {
  const { initialPage } = Route.useRouteContext();
  const today = useRestaurantToday();
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Avisos</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Los avisos aparecen en el sitio los días que elijas. Para dejar de
          tomar reservas, usá Cierres.
        </p>
      </div>
      <AdminNotices
        today={today}
        initialNotices={
          initialPage?.kind === "notices" && initialPage.from === today
            ? initialPage.data
            : undefined
        }
      />
    </>
  );
}

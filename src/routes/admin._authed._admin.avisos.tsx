import { createFileRoute } from "@tanstack/react-router";
import { AdminNotices } from "@/components/admin-notices";
import { useRestaurantToday } from "@/lib/restaurant-day";
import { parseISODate } from "../../convex/lib/reservationRules";
import { daysInSpan, MAX_CLOSURE_DAYS } from "@/lib/booking-closures";

export type NoticeSearch = { editar?: string; desde?: string; hasta?: string };

export const Route = createFileRoute("/admin/_authed/_admin/avisos")({
  validateSearch: ({ editar, desde, hasta }: Record<string, unknown>): NoticeSearch => {
    if (typeof editar === "string" && editar) return { editar };
    if (
      typeof desde === "string" && typeof hasta === "string" &&
      parseISODate(desde) && parseISODate(hasta) && desde <= hasta &&
      daysInSpan(desde, hasta) <= MAX_CLOSURE_DAYS
    ) return { desde, hasta };
    return { editar: undefined, desde: undefined, hasta: undefined };
  },
  component: NoticesPage,
});

function NoticesPage() {
  const { isPrimary, initialPage } = Route.useRouteContext();
  const today = useRestaurantToday();
  const request = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <AdminNotices
      today={today}
      isPrimary={isPrimary}
      request={request}
      onOpened={() => void navigate({ search: {}, replace: true })}
      initialNotices={
        initialPage?.kind === "notices" && initialPage.from === today
          ? initialPage.data
          : undefined
      }
    />
  );
}

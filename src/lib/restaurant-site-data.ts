import type { QueryClient } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "../../convex/_generated/api";
import { restaurantNow } from "../../convex/lib/reservationRules";

export type Address = { slug: string } | { domain: string };
export type View = "reserva" | "navidad";
export function siteSearch(input: Record<string, unknown>): { vista?: View } {
  return input.vista === "reserva" || input.vista === "navidad" ? { vista: input.vista } : {};
}

export const profileQuery = (address: Address) => convexQuery(api.restaurants.get, address);

export function siteHead({
  loaderData,
}: {
  loaderData?: { name: string; description: string; domain?: string | null };
}) {
  return {
    links: loaderData?.domain ? [{ rel: "canonical", href: `https://${loaderData.domain}/` }] : [],
    meta: [
      { title: loaderData?.name ?? "Restaurante" },
      { name: "description", content: loaderData?.description ?? "" },
    ],
  };
}

/** Seed the normal live keys from one consistent read of the published
 * address and view. Don't ship the combined response a second time. */
export async function loadSite(client: QueryClient, address: Address, vista?: View) {
  const from = restaurantNow().date;
  const profile = profileQuery(address);
  if (import.meta.env.SSR) {
    const { ConvexHttpClient } = await import("convex/browser");
    const http = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);
    const page = await http.query(api.restaurants.page, { ...address, vista, from });
    if (!page) return null;
    const { slug } = page.profile;
    client.setQueryData(profile.queryKey, page.profile);
    if (page.kind === "reserva") {
      client.setQueryData(convexQuery(api.bookingClosures.listUpcoming, { slug, from }).queryKey, page.closures);
    } else if (page.kind === "menu") {
      client.setQueryData(convexQuery(api.menu.get, { slug }).queryKey, page.menu);
    }
    return page.profile;
  }

  // On link intent start the requested view as soon as the slug is known.
  // Navigation can continue while availability connects.
  const site = client.ensureQueryData(profile);
  const slug = "slug" in address ? address.slug : (await site)?.slug;
  if (slug && vista === "reserva") {
    void client.prefetchQuery(convexQuery(api.bookingClosures.listUpcoming, { slug, from }));
  } else if (slug && !vista) {
    void client.prefetchQuery(convexQuery(api.menu.get, { slug }));
  }
  return site;
}

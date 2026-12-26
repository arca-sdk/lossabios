import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { RestaurantSite, Unavailable } from "@/components/restaurant-site";
import { loadSite, siteHead, siteSearch } from "@/lib/restaurant-site-data";
import { currentDomain } from "@/lib/site-host";

// Keep the original home redirect on shared hosts. Every custom host has its
// own query cache key, and an unknown or unpublished domain gets a 404.
export const Route = createFileRoute("/")({
  validateSearch: siteSearch,
  loaderDeps: ({ search }) => ({ vista: search.vista }),
  loader: async ({ deps, context }) => {
    const domain = currentDomain();
    if (domain === undefined) throw redirect({ to: "/menu", replace: true });
    const profile = await loadSite(context.queryClient, { domain }, deps.vista);
    if (!profile) throw notFound();
    return { domain, name: profile.name, description: profile.description };
  },
  head: siteHead,
  component: DomainSite,
  notFoundComponent: Unavailable,
});

function DomainSite() {
  const { domain } = Route.useLoaderData();
  const { vista } = Route.useSearch();
  return <RestaurantSite address={{ domain }} vista={vista} />;
}

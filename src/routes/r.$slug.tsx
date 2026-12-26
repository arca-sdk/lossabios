import { createFileRoute, notFound } from "@tanstack/react-router";
import { RestaurantSite, Unavailable } from "@/components/restaurant-site";
import { loadSite, siteHead, siteSearch } from "@/lib/restaurant-site-data";

export const Route = createFileRoute("/r/$slug")({
  validateSearch: siteSearch,
  loaderDeps: ({ search }) => ({ vista: search.vista }),
  loader: async ({ deps, context, params }) => {
    const profile = await loadSite(context.queryClient, { slug: params.slug }, deps.vista);
    if (!profile) throw notFound();
    return { name: profile.name, description: profile.description, domain: profile.domain };
  },
  head: siteHead,
  component: SlugSite,
  notFoundComponent: Unavailable,
});

function SlugSite() {
  const { slug } = Route.useParams();
  const { vista } = Route.useSearch();
  return <RestaurantSite address={{ slug }} vista={vista} />;
}

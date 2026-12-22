import { createFileRoute, notFound } from "@tanstack/react-router";
import {
  RestaurantSite,
  Unavailable,
  profileQuery,
  siteHead,
  siteSearch,
} from "@/components/restaurant-site";

export const Route = createFileRoute("/r/$slug")({
  validateSearch: siteSearch,
  loader: async ({ context, params }) => {
    const profile = await context.queryClient.ensureQueryData(profileQuery({ slug: params.slug }));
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

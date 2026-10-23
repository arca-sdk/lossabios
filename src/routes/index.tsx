import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * The menu is the home page. `vercel.json` already redirects a request for
 * `/`, but a navigation inside the app (a link, or Clerk falling back to `/`)
 * never reaches Vercel, so the router redirects it here as well.
 */
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/menu", replace: true });
  },
});

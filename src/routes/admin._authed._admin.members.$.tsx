import { OrganizationProfile } from "@clerk/tanstack-react-start";
import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * Where the owner invites the staff of the restaurant and removes them.
 * Catch-all so Clerk can own its sub-paths
 * (`/admin/members/organization-members`, …) with path-based routing.
 */
export const Route = createFileRoute("/admin/_authed/_admin/members/$")({
  beforeLoad: ({ context }) => {
    if (!context.isAdmin) {
      throw redirect({ to: "/admin" });
    }
  },
  component: MembersPage,
});

function MembersPage() {
  return (
    <div className="flex justify-center">
      <OrganizationProfile path="/admin/members" />
    </div>
  );
}

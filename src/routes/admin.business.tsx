import { useEffect, useRef, useState } from "react";
import {
  OrganizationList,
  useOrganizationList,
} from "@clerk/tanstack-react-start";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";

import { getAuthState } from "#/server/functions";

/**
 * Where a signed-in staff member without an active restaurant lands. Every
 * row in Convex belongs to a restaurant (a Clerk organization), so nothing
 * else in the admin can load until the session names one.
 */
export const Route = createFileRoute("/admin/business")({
  beforeLoad: async () => {
    const { userId, orgId } = await getAuthState();
    if (!userId) {
      throw redirect({ href: "/admin/sign-in" });
    }
    if (orgId) {
      throw redirect({ to: "/admin" });
    }
  },
  component: BusinessPage,
});

/**
 * The staff all belong to Los Sabios alone, so whoever belongs to exactly
 * one organization is sent straight in: Clerk starts every session without
 * an active organization, and picking the only option each time would be
 * noise. Everyone else gets Clerk's list: someone new, to accept their
 * invitation; someone who belongs to several, to say which one.
 */
function BusinessPage() {
  const router = useRouter();
  const { isLoaded, setActive, userMemberships } = useOrganizationList({
    userMemberships: true,
  });
  const entering = useRef(false);
  // A failed automatic entry falls back to Clerk's list, where picking the
  // restaurant tries again.
  const [enterFailed, setEnterFailed] = useState(false);

  // `count` spans every page of memberships; `data` is only the first one.
  const membership =
    userMemberships?.count === 1 ? userMemberships.data?.[0] : undefined;
  const loading = !isLoaded || userMemberships.isLoading;

  useEffect(() => {
    if (!isLoaded || !membership || entering.current) return;
    entering.current = true;
    setActive({ organization: membership.organization.id })
      .then(() => router.navigate({ to: "/admin" }))
      .catch(() => setEnterFailed(true));
  }, [isLoaded, membership, setActive, router]);

  if (loading || (membership && !enterFailed)) {
    return (
      <p className="py-16 text-center text-sm text-muted-foreground">
        Abriendo el restaurante…
      </p>
    );
  }

  return (
    <div className="flex flex-col items-center gap-6 px-4 py-8">
      {enterFailed ? (
        <p className="text-sm text-destructive">
          No se pudo abrir el restaurante. Elegilo de la lista para intentarlo
          de nuevo.
        </p>
      ) : null}
      <OrganizationList
        hidePersonal
        afterSelectOrganizationUrl="/admin"
        afterCreateOrganizationUrl="/admin"
      />
    </div>
  );
}

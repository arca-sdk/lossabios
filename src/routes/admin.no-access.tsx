import { SignOutButton } from "@clerk/tanstack-react-start";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { getAuthState } from "#/server/functions";

/**
 * Where a signed-in account outside the restaurant lands (see
 * routes/admin._authed.tsx). Nothing of the admin renders for it.
 */
export const Route = createFileRoute("/admin/no-access")({
  beforeLoad: async () => {
    const { userId, hasAccess } = await getAuthState();
    if (!userId) {
      throw redirect({ href: "/admin/sign-in" });
    }
    if (hasAccess) {
      throw redirect({ to: "/admin" });
    }
  },
  component: NoAccessPage,
});

function NoAccessPage() {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-4 px-4 py-16 text-center">
      <h1 className="text-xl font-semibold tracking-tight">Sin acceso</h1>
      <p className="text-sm text-muted-foreground">
        Esta cuenta no tiene acceso al panel de Los Sabios.
      </p>
      <SignOutButton>
        <Button variant="outline">Cerrar sesión</Button>
      </SignOutButton>
    </div>
  );
}

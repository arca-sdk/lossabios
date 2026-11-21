import { useEffect, useRef, useState } from "react";
import {
  OrganizationList,
  SignOutButton,
  useOrganizationList,
  useUser,
} from "@clerk/tanstack-react-start";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { claimPendingMembership, getAuthState } from "#/server/functions";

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
    // Someone the owner added before they had an account joins here, on
    // their first visit; the page below then finds the membership and
    // enters the restaurant.
    await claimMembership();
  },
  component: BusinessPage,
});

/** A failure only means they wait to be added, as if nobody listed them. */
async function claimMembership() {
  try {
    await claimPendingMembership();
  } catch (error) {
    console.error("Could not check for a pending membership:", error);
  }
}

/**
 * The staff all belong to Los Sabios alone, so whoever belongs to exactly
 * one organization is sent straight in: Clerk starts every session without
 * an active organization, and picking the only option each time would be
 * noise. Someone in none (and not pending, see `beforeLoad`) waits for the
 * owner to add them from Equipo, by the email of their Google account.
 * Everyone else gets Clerk's list:
 * someone with an invitation, to accept it; someone who belongs to several,
 * to say which one.
 */
function BusinessPage() {
  const router = useRouter();
  const { isLoaded, setActive, userMemberships, userInvitations } =
    useOrganizationList({
      userMemberships: true,
      userInvitations: true,
    });
  const entering = useRef(false);
  // A failed automatic entry falls back to Clerk's list, where picking the
  // restaurant tries again.
  const [enterFailed, setEnterFailed] = useState(false);

  // `count` spans every page of memberships; `data` is only the first one.
  const membership =
    userMemberships?.count === 1 ? userMemberships.data?.[0] : undefined;
  const loading =
    !isLoaded || userMemberships.isLoading || userInvitations.isLoading;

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

  if (userMemberships.count === 0 && userInvitations.count === 0) {
    return (
      <WaitingToBeAdded
        // Once the owner has added them, the membership shows up and the
        // effect above enters the restaurant. Claiming again first covers an
        // addition that came out pending because their account was brand new.
        onCheck={async () => {
          await claimMembership();
          await userMemberships.revalidate();
        }}
      />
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

/**
 * A Google account that signed in but isn't in the team yet: either staff
 * about to be added, or someone who shouldn't be here at all.
 */
function WaitingToBeAdded({ onCheck }: { onCheck: () => Promise<void> }) {
  const { user } = useUser();
  const email = user?.primaryEmailAddress?.emailAddress;
  const [checking, setChecking] = useState(false);
  // How the last check went; one that finds the membership leaves this page.
  const [outcome, setOutcome] = useState<"not_yet" | "failed" | null>(null);

  async function check() {
    setChecking(true);
    setOutcome(null);
    try {
      await onCheck();
      setOutcome("not_yet");
    } catch {
      setOutcome("failed");
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-4 px-4 py-16 text-center">
      <h1 className="text-xl font-semibold tracking-tight">
        Todavía no estás en el equipo
      </h1>
      <p className="text-sm text-muted-foreground">
        Pedile al dueño de Los Sabios que te agregue desde Equipo
        {email ? (
          <>
            {" "}
            con este email: <strong className="text-foreground">{email}</strong>
          </>
        ) : null}
        .
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => void check()} disabled={checking}>
          {checking ? "Revisando…" : "Ya me agregaron"}
        </Button>
        <SignOutButton>
          <Button variant="outline">Entrar con otra cuenta</Button>
        </SignOutButton>
      </div>
      {outcome === "not_yet" ? (
        <p role="status" className="text-sm text-muted-foreground">
          Todavía no te agregaron. Avisale y probá de nuevo en un rato.
        </p>
      ) : outcome === "failed" ? (
        <p role="alert" className="text-sm text-destructive">
          No se pudo revisar. Revisá la conexión y probá de nuevo.
        </p>
      ) : null}
    </div>
  );
}

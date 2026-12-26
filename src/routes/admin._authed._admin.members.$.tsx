import { useState } from "react";
import { OrganizationProfile, useAuth } from "@clerk/tanstack-react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { format } from "date-fns";
import { es } from "date-fns/locale";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  addMemberByEmail,
  listPendingMembers,
  removePendingMember,
} from "#/server/functions";
import type { AddMemberResult } from "#/server/members";

function pendingKey(orgId: string) {
  return ["pending-members", orgId] as const;
}

/**
 * Where the owner adds the staff of the restaurant and removes them.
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
  // Bumped after each addition: remounting Clerk's member list makes it
  // fetch again and show whoever was just added.
  const [profileKey, setProfileKey] = useState(0);

  return (
    <>
      <AddMemberCard onAdded={() => setProfileKey((key) => key + 1)} />
      <div className="flex justify-center">
        <OrganizationProfile
          key={profileKey}
          path="/admin/members"
          appearance={{
            elements: {
              // Clerk's invitations are emailed and need Email turned on in
              // the Clerk dashboard; the staff sign in with Google alone, so
              // the card above adds them instead.
              membersPageInviteButton: { display: "none" },
            },
          }}
        />
      </div>
    </>
  );
}

/**
 * Adds someone by the address of their Google account (src/server/members.ts).
 * Whoever already signed in is in the team at once; anyone else is listed as
 * pending and joins on their first sign-in. There is nothing to accept.
 */
function AddMemberCard({ onAdded }: { onAdded: () => void }) {
  const queryClient = useQueryClient();
  const { orgId } = Route.useRouteContext();
  const [email, setEmail] = useState("");
  const add = useMutation({
    mutationFn: (address: string) => addMemberByEmail({ data: { email: address, orgId } }),
    onSuccess: (result) => {
      if (result.status === "added" || result.status === "pending") {
        setEmail("");
      }
      if (result.status === "added") onAdded();
      void queryClient.invalidateQueries({ queryKey: pendingKey(orgId) });
    },
  });

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (add.isPending || !email.trim()) return;
    add.mutate(email);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Agregar al equipo</CardTitle>
        <CardDescription>
          Escribí el email de la cuenta de Google de la persona. Si ya entró
          alguna vez a /admin, queda en el equipo al instante; si no, queda
          pendiente y entra sola la primera vez que lo haga.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <form
          onSubmit={onSubmit}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <Field>
            <FieldLabel htmlFor="member-email">Email de Google</FieldLabel>
            <Input
              id="member-email"
              type="email"
              required
              autoComplete="off"
              inputMode="email"
              placeholder="nombre@example.com"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (!add.isPending) add.reset();
              }}
            />
          </Field>
          <Button type="submit" disabled={add.isPending}>
            {add.isPending ? "Agregando…" : "Agregar"}
          </Button>
        </form>
        {add.isError ? (
          <p role="alert" className="text-sm text-destructive">
            No se pudo agregar. Revisá la conexión y probá de nuevo.
          </p>
        ) : add.data ? (
          <ResultMessage result={add.data} />
        ) : null}
        <PendingMembers />
      </CardContent>
    </Card>
  );
}

/** Who the owner added but hasn't signed in yet, each removable. */
function PendingMembers() {
  const queryClient = useQueryClient();
  const { orgId, userId } = Route.useRouteContext();
  const { sessionId } = useAuth();
  const { data: pending, isError } = useQuery({
    queryKey: [...pendingKey(orgId), userId, sessionId],
    queryFn: () => listPendingMembers({ data: { orgId } }),
    enabled: !!sessionId,
    staleTime: 10_000,
    gcTime: 10_000,
  });
  const remove = useMutation({
    mutationFn: (email: string) => removePendingMember({ data: { email, orgId } }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: pendingKey(orgId) }),
  });

  if (isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        No se pudo cargar la lista de pendientes. Recargá la página para
        reintentar.
      </p>
    );
  }
  if (!pending?.length) return null;

  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <p className="text-sm font-medium">Pendientes</p>
      <p className="text-xs text-muted-foreground">
        Todavía no entraron. Cuando entren a /admin con su cuenta de Google,
        pasan al equipo.
      </p>
      <ul className="flex flex-col divide-y">
        {pending.map((member) => (
          <li
            key={member.email}
            className="flex items-center justify-between gap-3 py-2"
          >
            <div className="min-w-0">
              <p className="truncate text-sm">{member.email}</p>
              {member.addedAt ? (
                <p className="text-xs text-muted-foreground">
                  Agregado el{" "}
                  {format(member.addedAt, "d 'de' MMMM", { locale: es })}
                </p>
              ) : null}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={remove.isPending && remove.variables === member.email}
              onClick={() => remove.mutate(member.email)}
            >
              Quitar
            </Button>
          </li>
        ))}
      </ul>
      {remove.isError ? (
        <p role="alert" className="text-sm text-destructive">
          No se pudo quitar. Revisá la conexión y probá de nuevo.
        </p>
      ) : null}
    </div>
  );
}

function ResultMessage({ result }: { result: AddMemberResult }) {
  switch (result.status) {
    case "added":
      return (
        <p role="status" className="text-sm text-muted-foreground">
          Listo: {result.name} ya está en el equipo. Si tiene /admin abierto,
          que toque «Ya me agregaron».
        </p>
      );
    case "already_member":
      return (
        <p role="status" className="text-sm text-muted-foreground">
          {result.name} ya está en el equipo.
        </p>
      );
    case "pending":
      return (
        <p role="status" className="text-sm text-muted-foreground">
          {result.email} todavía no entró. Quedó pendiente: cuando entre a
          /admin con esa cuenta de Google, pasa directo al equipo.
        </p>
      );
    case "limit_reached":
      return (
        <p role="alert" className="text-sm text-destructive">
          El equipo llegó al máximo de personas que permite Clerk. Sacá a
          alguien de la lista o subí el límite en el panel de Clerk.
        </p>
      );
    case "invalid_email":
      return (
        <p role="alert" className="text-sm text-destructive">
          Revisá el email: no parece una dirección válida.
        </p>
      );
  }
}

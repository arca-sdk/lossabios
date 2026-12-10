import { useState } from "react";
import { useConvexAction } from "@convex-dev/react-query";
import { useMutation } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { api } from "../../convex/_generated/api";
import type { Delivery } from "../../convex/monitoring";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { TEST_ERROR } from "@/lib/monitoring";
import { failForSentry } from "#/server/functions";

/**
 * Makes an error on purpose in each place Sentry listens (the browser, the
 * app's server, Convex), to see them arrive after setting Sentry up or
 * changing it. For the owner; nothing links here.
 */
export const Route = createFileRoute("/admin/_authed/_admin/sentry")({
  beforeLoad: ({ context }) => {
    if (!context.isAdmin) {
      throw redirect({ to: "/admin" });
    }
  },
  component: SentryTestPage,
});

function SentryTestPage() {
  const [browser, setBrowser] = useState<Delivery>();
  const server = useMutation({ mutationFn: failOnServer });
  const sendTest = useConvexAction(api.monitoring.sendTest);
  const convex = useMutation({ mutationFn: () => sendTest({}) });

  function failInBrowser() {
    if (!import.meta.env.VITE_SENTRY_DSN) {
      setBrowser("off");
      return;
    }
    setBrowser("sent");
    // Thrown and left uncaught, as a bug would be.
    throw new Error(`${TEST_ERROR}: an error in the browser`);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Probar Sentry</CardTitle>
        <CardDescription>
          Cada botón provoca un error a propósito. Tiene que aparecer en
          Sentry, en Issues, en menos de un minuto, con un nombre que empieza
          con «{TEST_ERROR}».
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col divide-y">
        <Trial
          place="Navegador"
          dsnHome="Vercel"
          result={browser}
          onRun={failInBrowser}
        />
        <Trial
          place="Servidor"
          dsnHome="Vercel"
          result={server.data}
          pending={server.isPending}
          broken={server.isError}
          onRun={() => server.mutate()}
        />
        <Trial
          place="Convex"
          dsnHome="Convex"
          result={convex.data}
          pending={convex.isPending}
          broken={convex.isError}
          onRun={() => convex.mutate()}
        />
      </CardContent>
    </Card>
  );
}

/** "sent" once the server function failed the way it was asked to. */
async function failOnServer(): Promise<Delivery> {
  try {
    return await failForSentry();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith(TEST_ERROR)) {
      return "sent";
    }
    throw error;
  }
}

/** One place to fail in: its button, and how the last try went. */
function Trial({
  place,
  dsnHome,
  result,
  pending = false,
  broken = false,
  onRun,
}: {
  place: string;
  /** Where this place's SENTRY_DSN is set. */
  dsnHome: string;
  result: Delivery | undefined;
  pending?: boolean;
  /** The try itself failed: no connection, or not an owner. */
  broken?: boolean;
  onRun: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{place}</p>
        {broken ? (
          <p role="alert" className="text-sm text-destructive">
            No se pudo provocar el error. Revisá la conexión y probá de nuevo.
          </p>
        ) : result === "sent" ? (
          <p role="status" className="text-sm text-muted-foreground">
            Error enviado. Buscalo en Sentry.
          </p>
        ) : result === "off" ? (
          <p role="alert" className="text-sm text-destructive">
            Sentry está apagado acá: falta SENTRY_DSN en {dsnHome}.
          </p>
        ) : result === "failed" ? (
          <p role="alert" className="text-sm text-destructive">
            Sentry no recibió el error. El motivo está en los logs de {dsnHome}.
          </p>
        ) : null}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={onRun}
      >
        {pending ? "Provocando…" : "Provocar error"}
      </Button>
    </div>
  );
}

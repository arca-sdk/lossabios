import { useState, type FormEvent } from "react";
import { Link, createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useAction, useConvexAuth } from "convex/react";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { Copy, LockKeyhole } from "lucide-react";
import { adminTabQuery } from "@/lib/admin-tab-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "../../convex/_generated/api";

export const Route = createFileRoute("/admin/_authed/_admin/integrations")({
  beforeLoad: ({ context }) => {
    if (!context.isAdmin) throw redirect({ to: "/admin" });
  },
  component: Integrations,
});

type Settings = FunctionReturnType<typeof api.integrations.settings>;
type Provider = "payment" | "whatsapp";

function Integrations() {
  const { orgId, isPrimary, restaurantName, initialPage } = Route.useRouteContext();
  const { isAuthenticated } = useConvexAuth();
  const { data, isError, isPlaceholderData } = useQuery({
    ...adminTabQuery(api.integrations.settings, isAuthenticated ? {} : "skip"),
    placeholderData: initialPage?.kind === "integrations" ? initialPage.data : undefined,
  });
  if (isError || (data && orgId !== data.orgId)) {
    return <p role="alert">No pudimos cargar las integraciones. Volvé a entrar al panel.</p>;
  }
  if (!data) return <p role="status">Cargando…</p>;
  return (
    <div className="space-y-5 ph-mask">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Integraciones</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {isPrimary ? "Los Sabios" : restaurantName} · Podés tomar reservas sin conectar estos
          servicios.
        </p>
      </header>
      {data.needsProfile ? (
        <p>
          Primero{" "}
          <Link to="/admin/restaurant" className="underline">
            guardá el sitio
          </Link>{" "}
          para generar los enlaces del restaurante. No hace falta publicarlo.
        </p>
      ) : !data.canSave ? (
        <p role="alert">
          La plataforma todavía no habilitó el guardado de credenciales. Las conexiones existentes
          siguen vigentes.
        </p>
      ) : (
        <>
          <p className="flex gap-2 text-sm text-muted-foreground">
            <LockKeyhole className="size-4 shrink-0" />
            Solo los administradores pueden cambiar las credenciales. Se guardan cifradas. Dejá los
            campos de clave vacíos para mantener las actuales.
          </p>
          {/* Replace uncontrolled defaults once, before staff can edit. */}
          <IntegrationForm key={`payment-${isPlaceholderData}`} data={data} provider="payment" readOnly={isPlaceholderData} />
          <IntegrationForm key={`whatsapp-${isPlaceholderData}`} data={data} provider="whatsapp" readOnly={isPlaceholderData} />
          {!isPrimary && (
            <Link to="/admin/restaurant" className="inline-block text-sm underline">
              Volver al sitio del restaurante
            </Link>
          )}
        </>
      )}
    </div>
  );
}

function CopyLink({ url }: { url: string }) {
  const [notice, setNotice] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-3">
      <code className="min-w-0 flex-1 break-all text-xs select-all">{url}</code>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setNotice("Copiado");
          } catch {
            setNotice("Seleccioná el enlace para copiarlo.");
          }
        }}
      >
        <Copy className="size-4" />
        Copiar
      </Button>
      {notice && (
        <span role="status" className="text-xs">
          {notice}
        </span>
      )}
    </div>
  );
}

function Secret({ name, label, saved }: { name: string; label: string; saved?: boolean }) {
  return (
    <label className="block space-y-1.5">
      <span>{label}</span>
      <Input
        type="password"
        name={name}
        autoComplete="new-password"
        required={!saved}
        maxLength={2048}
        placeholder={saved ? "Guardado · escribí para reemplazar" : "Ingresá la credencial"}
      />
    </label>
  );
}

function IntegrationForm({ data, provider, readOnly }: { data: Settings; provider: Provider; readOnly: boolean }) {
  const router = useRouter();
  const save = useAction(api.integrations.save);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  // The inputs are uncontrolled. Keep the version they were edited against
  // so a live update can't silently authorize an overwrite of newer settings.
  const [draftVersion, setDraftVersion] = useState<number>();
  const version = draftVersion ?? data.version;
  const conflict = version !== data.version && !pending;
  const payment = provider === "payment";
  const p = data.payment;
  const w = data.messaging;
  const webhook = data.webhooks?.[provider];
  const configured = payment ? data.payments : data.whatsapp || data.orderWhatsapp;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || readOnly || conflict) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const field = (key: string) => String(fields.get(key) ?? "").trim();
    setPending(true);
    setError("");
    setSaved(false);
    try {
      await save({
        expectedOrgId: data.orgId,
        version,
        input: payment
          ? {
              payment: {
                token: field("token"),
                secret: field("secret"),
                descriptor: field("descriptor"),
              },
            }
          : {
              whatsapp: {
                key: field("key"),
                secret: field("secret"),
                enabled: fields.has("enabled"),
                from: field("from"),
                language: field("language"),
                booking: field("booking"),
                bookingNotes: field("bookingNotes"),
                order: field("order"),
                orderNotes: field("orderNotes"),
              },
            },
      });
      for (const el of form.querySelectorAll<HTMLInputElement>('input[type="password"]'))
        el.value = "";
      setDraftVersion(undefined);
      setSaved(true);
      void router.invalidate();
    } catch (e) {
      setError(
        e instanceof ConvexError && typeof e.data === "string"
          ? e.data
          : "No pudimos guardar los cambios. Revisá la conexión.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <form
      className="space-y-4 rounded-2xl border p-5 text-sm"
      onSubmit={submit}
      autoComplete="off"
      onChange={() => {
        setDraftVersion(version);
        setSaved(false);
        setError("");
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{payment ? "Mercado Pago" : "WhatsApp · YCloud"}</h2>
        <span className="rounded-full bg-muted px-3 py-1 text-xs">
          {configured ? "Configurado" : !payment && w && !w.enabled ? "En pausa" : "Sin configurar"}
        </span>
      </div>
      <p>
        {payment
          ? "En la aplicación de Mercado Pago de este restaurante, configurá un webhook de órdenes (Order). Usá la cuenta que va a recibir los pagos."
          : "En YCloud, agregá un webhook para whatsapp.message.updated. Usá el número conectado a la cuenta del restaurante."}
      </p>
      {webhook ? (
        <CopyLink url={webhook} />
      ) : (
        <p role="alert">No hay una URL de webhook disponible en este entorno.</p>
      )}
      <fieldset key={version} className="grid min-w-0 gap-4 sm:grid-cols-2" disabled={pending || readOnly}>
        <Secret
          label={payment ? "Access token" : "API key"}
          name={payment ? "token" : "key"}
          saved={payment ? p?.hasToken : w?.hasKey}
        />
        <Secret
          label="Secreto del webhook"
          name="secret"
          saved={payment ? p?.hasSecret : w?.hasSecret}
        />
        {payment ? (
          <>
            <label className="space-y-1.5 sm:col-span-2">
              Nombre en el resumen de la tarjeta
              <Input
                name="descriptor"
                maxLength={22}
                defaultValue={p?.descriptor}
                placeholder="Nombre del restaurante"
              />
            </label>
            <p className="sm:col-span-2 text-muted-foreground">
              Los cobros online son para pedidos de Navidad. Si tenés pagos o devoluciones
              pendientes, conservá la misma cuenta al renovar la clave.
            </p>
          </>
        ) : (
          <>
            <label className="space-y-1.5">
              Número de WhatsApp
              <Input
                name="from"
                type="tel"
                required
                defaultValue={w?.from}
                placeholder="+5491123456789"
              />
            </label>
            <label className="space-y-1.5">
              Idioma de las plantillas
              <Input name="language" required defaultValue={w?.language ?? "es_AR"} />
            </label>
            <p className="sm:col-span-2 text-muted-foreground">
              Usá los nombres de las plantillas aprobadas. Completá los dos nombres de cada servicio
              que quieras activar. Dejá el otro par vacío si no lo usás.
            </p>
            {(["booking", "order"] as const).map((key) => (
              <div key={key} className="space-y-3 border-t pt-3 sm:col-span-2">
                <h3 className="font-medium">{key === "booking" ? "Reservas" : "Pedidos"}</h3>
                <p className="text-muted-foreground">
                  Variables en orden:{" "}
                  {key === "booking"
                    ? "nombre, fecha, hora y personas"
                    : "nombre, detalle del pedido, total y retiro"}
                  . La quinta variable es la nota. Usá este enlace para el botón de la plantilla.
                </p>
                <CopyLink
                  url={
                    data.siteUrl +
                    (key === "booking" ? "/reserva/cancelar/" : "/navidad/pedido/") +
                    "{{1}}"
                  }
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1.5">
                    Sin notas
                    <Input name={key} defaultValue={w?.[key]} />
                  </label>
                  <label className="space-y-1.5">
                    Con notas
                    <Input
                      name={key + "Notes"}
                      defaultValue={key === "booking" ? w?.bookingNotes : w?.orderNotes}
                    />
                  </label>
                </div>
              </div>
            ))}
            <label className="flex items-center gap-2 sm:col-span-2">
              <input type="checkbox" name="enabled" defaultChecked={w?.enabled ?? true} />
              Enviar confirmaciones automáticas
            </label>
          </>
        )}
      </fieldset>
      {conflict && (
        <div role="alert" className="space-y-2">
          <p>Las integraciones cambiaron mientras editabas. Descartá tus cambios para ver los datos actuales.</p>
          <Button type="button" variant="outline" onClick={() => {
            setDraftVersion(undefined);
            setError("");
          }}>
            Descartar mis cambios
          </Button>
        </div>
      )}
      <Button type="submit" disabled={pending || readOnly || conflict}>
        {pending ? "Guardando…" : payment ? "Guardar Mercado Pago" : "Guardar YCloud"}
      </Button>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {saved && (
        <p role="status">Cambios guardados. Verificá la conexión con una prueba en el proveedor.</p>
      )}
    </form>
  );
}

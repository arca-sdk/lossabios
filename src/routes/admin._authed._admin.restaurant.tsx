import { useState } from "react";
import { useOrganization } from "@clerk/tanstack-react-start";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useConvexMutation } from "@convex-dev/react-query";
import { Link, createFileRoute, redirect, useBlocker, useRouter } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { ConvexError } from "convex/values";
import { ExternalLink } from "lucide-react";
import { adminTabQuery } from "@/lib/admin-tab-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "../../convex/_generated/api";
import { sitePath } from "../../convex/lib/domains";
import { days, newProfile, shifts, type Profile } from "../../convex/lib/restaurant";

export const Route = createFileRoute("/admin/_authed/_admin/restaurant")({
  beforeLoad: ({ context }) => {
    if (!context.isAdmin || context.isPrimary) throw redirect({ to: "/admin" });
  },
  component: Settings,
});

function Settings() {
  const { orgId, initialPage } = Route.useRouteContext();
  const { organization } = useOrganization();
  const { isAuthenticated } = useConvexAuth();
  const router = useRouter();
  const { data, isError, isPlaceholderData } = useQuery({
    ...adminTabQuery(api.restaurants.forStaff, isAuthenticated ? {} : "skip"),
    placeholderData: initialPage?.kind === "site" ? initialPage.data : undefined,
  });
  const [draft, setDraft] = useState<Profile>();
  const save = useMutation({
    mutationFn: useConvexMutation(api.restaurants.save),
    onSuccess: () => {
      setDraft(undefined);
      void router.invalidate();
    },
  });
  useBlocker({
    disabled: !draft,
    enableBeforeUnload: !!draft,
    shouldBlockFn: () => !window.confirm("¿Salir sin guardar los cambios del sitio?"),
  });
  if (!data) return <p>{isError ? "No se pudo cargar el sitio." : "Cargando…"}</p>;
  const value = draft ?? data.profile ?? newProfile(organization?.name ?? "");
  const readOnly = isPlaceholderData || (!data.profile && !organization);
  function change(fields: Partial<Profile>) {
    save.reset();
    setDraft({ ...value, ...fields });
  }
  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (readOnly || save.isPending) return;
        save.mutate({ profile: value, expectedOrgId: orgId });
      }}
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Sitio del restaurante</h1>
        {data.profile?.published && (
          <a
            className="flex items-center gap-2 text-sm underline"
            target="_blank"
            rel="noreferrer"
            href={sitePath(data.profile.slug, data.domain)}
          >
            Ver sitio <ExternalLink className="size-4" />
          </a>
        )}
      </header>
      <section className="rounded-2xl border bg-muted/30 p-5 text-sm space-y-2">
        <h2 className="font-semibold">Prepará tu restaurante</h2>
        <p>1. Guardá los datos y horarios de tu sitio. Podés dejarlo sin publicar.</p>
        <p>
          2. Cargá el{" "}
          <Link to="/admin/menu" className="underline">
            menú
          </Link>{" "}
          e invitá a tu{" "}
          <Link to="/admin/members/$" className="underline">
            equipo
          </Link>
          .
        </p>
        <p>
          3. Si querés cobrar online o enviar confirmaciones automáticas, configurá las{" "}
          <Link to="/admin/integrations" className="underline">
            integraciones
          </Link>
          .
        </p>
        <p>4. Marcá «Publicar sitio y recibir reservas» y guardá los cambios.</p>
      </section>
      <fieldset className="space-y-6" disabled={readOnly || save.isPending}>
        <section className="grid gap-4 rounded-2xl border p-5 text-sm sm:grid-cols-2">
          <label className="space-y-2">
            Nombre público
            <Input
              required
              maxLength={80}
              value={value.name}
              onChange={(e) => change({ name: e.target.value })}
            />
          </label>
          <label className="space-y-2">
            Enlace alternativo permanente
            <span className="flex items-center gap-1">
              /r/
              <Input
                required
                maxLength={60}
                disabled={!!data.profile}
                value={value.slug}
                onChange={(e) => change({ slug: e.target.value })}
              />
            </span>
          </label>
          <div className="sm:col-span-2 space-y-1">
            <strong>Dominio propio</strong>
            <p className="break-all">{data.domain ?? "Sin conectar"}</p>
            <p className="text-muted-foreground">
              {data.domain
                ? "Los enlaces públicos y de pago usan este dominio. El enlace alternativo sigue funcionando."
                : "Para conectar un dominio, guardá el sitio y pedile al administrador de la plataforma que verifique el dominio en Vercel y lo asigne a este restaurante."}
            </p>
          </div>
          <label className="space-y-2">
            Dirección
            <Input
              required
              maxLength={200}
              value={value.address}
              onChange={(e) => change({ address: e.target.value })}
            />
          </label>
          <label className="space-y-2">
            WhatsApp con código de país
            <Input
              required
              type="tel"
              placeholder="5491123456789"
              value={value.whatsapp}
              onChange={(e) => change({ whatsapp: e.target.value })}
            />
          </label>
          <label className="space-y-2 sm:col-span-2">
            Descripción corta
            <Input
              maxLength={300}
              value={value.description}
              onChange={(e) => change({ description: e.target.value })}
            />
          </label>
          <label className="space-y-2">
            Logo (URL HTTPS opcional)
            <Input
              type="url"
              value={value.logo}
              onChange={(e) => change({ logo: e.target.value })}
            />
          </label>
          <label className="space-y-2">
            Color de marca
            <Input
              type="color"
              value={value.color}
              onChange={(e) => change({ color: e.target.value })}
            />
          </label>
        </section>
        <section className="rounded-2xl border p-5 text-sm">
          <h2 className="text-lg font-semibold">Horarios de atención</h2>
          <p className="mt-1 mb-4 text-muted-foreground">
            Hora de Buenos Aires. Dejá ambos campos vacíos para cerrar el servicio. Las reservas se
            ofrecen cada 30 minutos hasta el cierre.
          </p>
          {value.hours.map((day, i) => (
            <div
              key={i}
              className="grid items-center gap-3 border-t py-3 md:grid-cols-[6rem_1fr_1fr]"
            >
              <strong>{days[i]}</strong>
              {shifts.map((key) => (
                <div key={key}>
                  <span className="text-xs text-muted-foreground">
                    {key === "lunch" ? "Almuerzo" : "Cena"}
                  </span>
                  <div className="flex items-center gap-2">
                    {(["start", "end"] as const).map((field) => (
                      <Input
                        key={field}
                        type="time"
                        className="min-w-0"
                        value={day[key][field]}
                        aria-label={`${days[i]} ${key === "lunch" ? "almuerzo" : "cena"} ${field === "start" ? "desde" : "hasta"}`}
                        onChange={(e) =>
                          change({
                            hours: value.hours.map((row, index) =>
                              index !== i
                                ? row
                                : {
                                    ...row,
                                    [key]: { ...row[key], [field]: e.target.value },
                                  },
                            ),
                          })
                        }
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </section>
        <section className="space-y-2 rounded-2xl border p-5 text-sm">
          <h2 className="text-lg font-semibold">Integraciones</h2>
          <p>WhatsApp de reservas · {data.whatsapp ? "Configurado" : "Sin configurar"}</p>
          <p>WhatsApp de pedidos · {data.orderWhatsapp ? "Configurado" : "Sin configurar"}</p>
          <p>Mercado Pago · {data.payments ? "Configurado" : "Sin configurar"}</p>
          <p className="text-muted-foreground">
            <Link className="underline" to="/admin/integrations">
              Configurar Mercado Pago y YCloud
            </Link>
            . Podés tomar reservas sin estas integraciones.
          </p>
          <label className="flex items-start gap-2 pt-2">
            <input
              type="checkbox"
              checked={value.christmas}
              onChange={(e) => change({ christmas: e.target.checked })}
            />
            Ofrecer el menú de Navidad 2026 con los combos, precios y fechas de la plataforma.
            Requiere Mercado Pago.
          </label>
        </section>
        <div className="sticky bottom-0 flex flex-wrap items-center gap-4 border-t bg-background py-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={value.published}
              onChange={(e) => change({ published: e.target.checked })}
            />
            Publicar sitio y recibir reservas
          </label>
          <Button type="submit">{save.isPending ? "Guardando…" : "Guardar cambios"}</Button>
          {save.isSuccess && <span role="status">Guardado</span>}
          {save.isError && (
            <p className="text-destructive" role="alert">
              {save.error instanceof ConvexError
                ? String(save.error.data)
                : "No se pudo guardar. Volvé a intentarlo."}
            </p>
          )}
        </div>
      </fieldset>
    </form>
  );
}

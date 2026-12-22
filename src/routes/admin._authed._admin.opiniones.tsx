import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useConvexAuth, usePaginatedQuery } from "convex/react";
import { useConvexMutation } from "@convex-dev/react-query";
import { useMutation } from "@tanstack/react-query";
import { api } from "../../convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import {
  categories,
  frequencies,
  keys,
  services,
  sources,
  statuses,
} from "../../convex/lib/feedback";
import { formatShortDate } from "../../convex/lib/reservationRules";
import { formatWhatsappNumber } from "../../convex/lib/phone";
import { cn } from "@/lib/utils";
import { formatAmount } from "../../convex/lib/menu";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DateInput } from "@/components/date-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/admin/_authed/_admin/opiniones")({
  component: Opinions,
});

const select = "block w-full rounded-lg border bg-background px-2 py-1.5 text-sm";
type Response = FunctionReturnType<typeof api.feedback.list>["page"][number];

function Opinions() {
  const { isAdmin } = Route.useRouteContext();
  const { isAuthenticated } = useConvexAuth();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Opiniones</h1>
        {isAdmin && isAuthenticated && (
          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>Lista de WhatsApp</DialogTrigger>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
              <DialogHeader className="pr-6">
                <DialogTitle>Lista de WhatsApp</DialogTitle>
                <DialogDescription>
                  Estas personas pidieron un único aviso cuando se habiliten los pedidos online.
                </DialogDescription>
              </DialogHeader>
              <Signups />
            </DialogContent>
          </Dialog>
        )}
      </div>
      {isAuthenticated ? <Responses /> : <p>Cargando…</p>}
    </>
  );
}

function Signups() {
  const page = usePaginatedQuery(api.feedback.signups, {}, { initialNumItems: 100 });
  const remove = useMutation({ mutationFn: useConvexMutation(api.feedback.removeSignup) });
  if (page.status === "LoadingFirstPage") return <p>Cargando…</p>;
  if (!page.results.length) return <p>Todavía no hay números en la lista.</p>;

  return (
    <>
      <p className="font-semibold">
        Números registrados ({page.results.length}
        {page.status !== "Exhausted" && "+"})
      </p>
      {remove.isError && <p role="alert">No se pudo eliminar el número. Volvé a intentar.</p>}
      <ul className="divide-y">
        {page.results.map((signup) => {
          const phone = formatWhatsappNumber(signup.phone);
          return (
            <li key={signup._id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <strong>{phone}</strong>
                <p className="text-muted-foreground">
                  {formatShortDate(signup.date)} ·{" "}
                  {signup.language === "zh" ? "Chino tradicional" : "Español"}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm(`¿Dar de baja a ${phone} de la lista de WhatsApp?`)) {
                    remove.mutate({ id: signup._id });
                  }
                }}
              >
                Dar de baja
              </Button>
            </li>
          );
        })}
      </ul>
      {page.status !== "Exhausted" && (
        <Button
          variant="outline"
          disabled={page.status === "LoadingMore"}
          onClick={() => page.loadMore(100)}
        >
          Ver más números
        </Button>
      )}
    </>
  );
}

function Responses() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [category, setCategory] = useState("");
  const [source, setSource] = useState("");
  const [status, setStatus] = useState("");
  const invalid = !!to && from > to;
  const page = usePaginatedQuery(
    api.feedback.list,
    invalid
      ? "skip"
      : {
          from,
          to: to || "9999-12-31",
        },
    { initialNumItems: 250 },
  );
  const rows = page.results.filter(
    (row) =>
      (!source || row.source === source) &&
      (!status || row.status === status) &&
      (!category ||
        (category === "survey" ? !!row.service : row.categories.some((key) => key === category))),
  );
  return (
    <>
      <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div>
          Desde
          <DateInput value={from} onValueChange={setFrom} aria-label="Desde" />
        </div>
        <div>
          Hasta
          <DateInput value={to} onValueChange={setTo} aria-label="Hasta" />
        </div>
        <label>
          Origen
          <select className={select} value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Todos</option>
            {keys(sources).map((key) => (
              <option key={key} value={key}>
                {sources[key]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Categoría
          <select className={select} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Todas</option>
            <option value="survey">Encuesta de pedidos</option>
            {keys(categories).map((key) => (
              <option key={key} value={key}>
                {categories[key][0]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Estado
          <select className={select} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todos</option>
            {keys(statuses).map((key) => (
              <option key={key} value={key}>
                {statuses[key]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {invalid ? (
        <p role="alert">Revisá el intervalo de fechas.</p>
      ) : page.status === "LoadingFirstPage" ? (
        <p>Cargando opiniones…</p>
      ) : (
        <>
          {page.status !== "Exhausted" && (
            <div className="space-y-2 text-sm">
              <p>
                Los filtros y los totales usan solo las {page.results.length} respuestas más
                recientes del período.
              </p>
              <Button
                variant="outline"
                disabled={page.status === "LoadingMore"}
                onClick={() => page.loadMore(250)}
              >
                Cargar más respuestas
              </Button>
            </div>
          )}
          {rows.length ? <Summary rows={rows} /> : <p>No hay opiniones para estos filtros.</p>}
          <div className="space-y-3">
            {rows.map((row) => (
              <ResponseCard key={row._id} row={row} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

function Summary({ rows }: { rows: Response[] }) {
  const survey = rows.filter((row) => row.service);
  const budgets = rows.flatMap((r) => (r.budget ? [r.budget] : []));
  return (
    <div className="space-y-3">
      <h2 className="font-semibold">
        Respuestas ({rows.length}) · Encuestas ({survey.length}) · Ideas (
        {rows.length - survey.length})
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Counts
          title="Pedidos online"
          labels={rows.flatMap((r) => (r.service ? [services[r.service][0]] : []))}
        />
        <Counts
          title="Frecuencia"
          labels={rows.flatMap((r) => (r.frequency ? [frequencies[r.frequency][0]] : []))}
        />
        <Counts
          title="Barrios de envío"
          labels={rows.flatMap((r) => (r.area ? [r.area.toLocaleLowerCase("es")] : []))}
        />
        <Counts
          title="Mejoras sugeridas"
          labels={rows.flatMap((r) => r.categories.map((c) => categories[c][0]))}
        />
        <Counts title="Origen" labels={rows.map((r) => sources[r.source])} />
        <Counts
          title="Respuestas por mes"
          labels={rows.map((r) => r.date.slice(0, 7))}
          chronological
        />
      </div>
      {!!budgets.length && (
        <p className="text-sm">
          Presupuesto promedio por persona · $
          {formatAmount(budgets.reduce((a, b) => a + b, 0) / budgets.length)} ({budgets.length}{" "}
          respuestas)
        </p>
      )}
    </div>
  );
}

function Counts({
  title,
  labels,
  chronological,
}: {
  title: string;
  labels: string[];
  chronological?: boolean;
}) {
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  const entries = [...counts].sort(([a, n], [b, m]) =>
    chronological ? b.localeCompare(a) : m - n,
  );
  if (!entries.length) return null;
  const max = Math.max(...counts.values());
  return (
    <Card className="gap-2 px-4">
      <h3 className="font-semibold">{title}</h3>
      <div className="max-h-44 space-y-2 overflow-y-auto">
        {entries.map(([label, n]) => (
          <div key={label}>
            <div className="flex justify-between gap-3">
              <span className="wrap-anywhere">{label}</span>
              <strong>{n}</strong>
            </div>
            <div
              className="mt-1 h-1 rounded-full bg-emerald-700"
              style={{ width: (n / max) * 100 + "%" }}
            />
          </div>
        ))}
      </div>
    </Card>
  );
}

function ResponseCard({ row }: { row: Response }) {
  const update = useMutation({ mutationFn: useConvexMutation(api.feedback.setStatus) });
  return (
    <Card className="gap-2 px-4 wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground">
          {formatShortDate(row.date)} · {sources[row.source]}
        </span>
        <select
          aria-label="Estado de la opinión"
          className={cn(select, "w-auto")}
          value={row.status}
          disabled={update.isPending}
          onChange={(e) =>
            update.mutate({ id: row._id, status: e.target.value as Response["status"] })
          }
        >
          {keys(statuses).map((key) => (
            <option key={key} value={key}>
              {statuses[key]}
            </option>
          ))}
        </select>
      </div>
      {update.isError && <p role="alert">No se pudo cambiar el estado. Volvé a intentar.</p>}
      <strong>
        {row.service
          ? services[row.service][0]
          : row.categories.map((c) => categories[c][0]).join(" · ") || "Idea"}
      </strong>
      {row.frequency && <p>{frequencies[row.frequency][0]}</p>}
      {row.area && <p>Barrio · {row.area}</p>}
      {row.dishes && <p>Pedido · {row.dishes}</p>}
      {row.budget && <p>Por persona · ${formatAmount(row.budget)}</p>}
      {row.comment && <p className="whitespace-pre-wrap">{row.comment}</p>}
    </Card>
  );
}

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery, useMutation } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { ConvexError } from "convex/values";
import { CalendarDays, Clock, MapPin, MessageCircle, Store } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { availableTimes, days, shifts, type Profile } from "../../convex/lib/restaurant";
import { WEEKDAY_KEYS, type BuffetSlot, type Flavor } from "../../convex/lib/menu";
import {
  COMBOS,
  formatPrice,
  orderTotal,
  MAX_QUANTITY_PER_LINE,
  type OrderLine,
} from "../../convex/lib/christmasMenu";
import { ordersOpen, PICKUP_DATE, PICKUP_SLOTS } from "../../convex/lib/christmasPickup";
import {
  addDays,
  restaurantNow,
  formatLongDate,
  MIN_PARTY_SIZE,
  MAX_PARTY_SIZE,
  BOOKING_WINDOW_DAYS,
  NAME_MAX_LENGTH,
  NOTES_MAX_LENGTH,
} from "../../convex/lib/reservationRules";
import { NoticeIndicators, PromoBanner } from "@/components/promo-banner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { COUNTRY_RESTRICTION_GUEST } from "@/lib/whatsapp-messages";
import { profileQuery, type Address, type View } from "@/lib/restaurant-site-data";

export function Unavailable() {
  return <p className="p-12 text-center">El sitio de este restaurante no está disponible.</p>;
}

const panel = "rounded-2xl border border-black/10 bg-white p-5 shadow-sm sm:p-7";
const select = "block h-10 w-full rounded-lg border bg-white px-3 text-base";
export function RestaurantSite({ address, vista }: { address: Address; vista?: View }) {
  const { data: site } = useSuspenseQuery(profileQuery(address));
  const [clock, setClock] = useState(() => restaurantNow());
  useEffect(() => {
    const timer = setInterval(() => setClock(restaurantNow()), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!site) return <Unavailable />;
  const { slug } = site;
  const order = site.christmas && site.payments && ordersOpen(Date.now());
  const active = vista === "navidad" && !order ? undefined : vista;
  const links = [
    { label: "Menú", vista: undefined },
    { label: "Reservar", vista: "reserva" as const },
    ...(order ? [{ label: "Navidad", vista: "navidad" as const }] : []),
  ];
  return (
    <div className="min-h-dvh bg-[#f7f6f2] text-stone-900" key={slug}>
      <PromoBanner slug={slug}>
        <header
          className="px-5 pt-12 pb-16 text-center text-white"
          style={{ background: `linear-gradient(#0008,#0009), ${site.color}` }}
        >
          {site.logo ? (
            <img
              src={site.logo}
              referrerPolicy="no-referrer"
              alt=""
              className="mx-auto size-24 rounded-full bg-white object-contain p-1"
            />
          ) : (
            <Store className="mx-auto size-9" />
          )}
          <h1 className="mt-4 text-4xl font-semibold tracking-tight wrap-anywhere">{site.name}</h1>
          <NoticeIndicators />
          {site.description && (
            <p className="mx-auto mt-3 max-w-lg text-base text-white/90">{site.description}</p>
          )}
          <div className="mt-5 flex flex-wrap justify-center gap-4 text-sm">
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(site.address)}`}
              className="inline-flex items-center gap-1.5 underline-offset-4 hover:underline"
            >
              <MapPin className="size-4" />
              {site.address}
            </a>
            <a className="inline-flex items-center gap-1.5" href={`https://wa.me/${site.whatsapp}`}>
              <MessageCircle className="size-4" />
              WhatsApp
            </a>
          </div>
        </header>
      </PromoBanner>
      <main className="mx-auto -mt-7 max-w-3xl space-y-6 px-4 pb-16">
        <nav className="mx-auto flex w-fit rounded-full border bg-white p-1.5 shadow-sm">
          {links.map((item) => (
            <Link
              key={item.label}
              {...("domain" in address
                ? { to: "/" as const }
                : { to: "/r/$slug" as const, params: { slug } })}
              search={{ vista: item.vista }}
              className={`rounded-full px-5 py-2.5 text-sm font-medium ${active === item.vista ? "bg-stone-900 text-white" : "hover:bg-stone-100"}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        {active === "reserva" ? (
          <Booking site={site} clock={clock} />
        ) : active === "navidad" ? (
          <Orders site={site} />
        ) : (
          <Menu slug={slug} />
        )}
        <section className={panel}>
          <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold">
            <Clock className="size-5" />
            Horarios
          </h2>
          {[1, 2, 3, 4, 5, 6, 0].map((i) => (
            <div className="flex justify-between gap-2 border-t py-2.5 text-sm" key={i}>
              <span>{days[i]}</span>
              <span className="text-right tabular-nums">
                {shifts
                  .map((key) => site.hours[i][key])
                  .filter((s) => s.start)
                  .map((s) => s.start + "–" + s.end)
                  .join(" · ") || "Cerrado"}
              </span>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}

function price(slot: BuffetSlot) {
  if (slot.kind === "closed") return "—";
  if (slot.kind === "weight") return formatPrice(slot.amount) + "/kg";
  return (
    formatPrice(slot.amount) +
    (slot.takeoutAmount ? " · " + formatPrice(slot.takeoutAmount) + "/kg" : "")
  );
}

function Menu({ slug }: { slug: string }) {
  const { data: menu } = useSuspenseQuery(convexQuery(api.menu.get, { slug }));
  const buffet = WEEKDAY_KEYS.filter((k) =>
    shifts.some((key) => menu.buffet[k][key].kind !== "closed"),
  );
  const sections: {
    title: string;
    rows: { name: string; zh?: string; amount: string; outOfStock: boolean; flavors?: Flavor[] }[];
  }[] = [
    {
      title: "Ramen",
      rows: menu.ramen.map((r) => ({
        ...r,
        amount: formatPrice(r.individual) + " · Combo " + formatPrice(r.combo),
      })),
    },
    { title: "Planchas", rows: menu.planchas.map((r) => ({ ...r, amount: formatPrice(r.price) })) },
    ...[menu.beverages, menu.asianBeverages].map((items, i) => ({
      title: i ? "Bebidas asiáticas" : "Bebidas",
      rows: items.map((r) => ({ ...r, amount: formatPrice(r.price) })),
    })),
  ];
  return (
    <>
      {buffet.length > 0 && (
        <section className={panel}>
          <h2 className="mb-4 text-xl font-semibold">Tenedor libre y comida por peso</h2>
          <div className="grid grid-cols-3 gap-2 text-right text-sm">
            <span />
            <strong>Almuerzo</strong>
            <strong>Cena</strong>
          </div>
          {buffet.map((k) => (
            <div key={k} className="mt-2 grid grid-cols-3 gap-2 border-t pt-2 text-right text-sm">
              <span className="text-left">{days[(WEEKDAY_KEYS.indexOf(k) + 1) % 7]}</span>
              {shifts.map((key) => (
                <span key={key}>{price(menu.buffet[k][key])}</span>
              ))}
            </div>
          ))}
        </section>
      )}
      {!buffet.length && sections.every((s) => !s.rows.length) && (
        <p className={panel}>Pronto vas a encontrar el menú acá.</p>
      )}
      {sections.map(
        (s) =>
          s.rows.length > 0 && (
            <section className={panel} key={s.title}>
              <h2 className="mb-4 text-xl font-semibold">{s.title}</h2>
              {s.rows.map((row, i) => (
                <div key={i} className="space-y-2 border-t py-3">
                  <div className="flex justify-between gap-4">
                    <span className="font-medium">
                      {row.name} {row.zh} {row.outOfStock && "· Agotado"}
                    </span>
                    <span className="text-right tabular-nums">{row.amount}</span>
                  </div>
                  {row.flavors && (
                    <div className="flex flex-wrap gap-2">
                      {row.flavors.map((f, j) => (
                        <span
                          className="inline-flex items-center gap-2 rounded-lg bg-stone-50 p-2 text-sm"
                          key={j}
                        >
                          {f.image && (
                            <img
                              alt=""
                              src={f.image}
                              loading="lazy"
                              className="size-12 object-contain"
                            />
                          )}
                          {f.name} {f.zh} {f.outOfStock && "· Agotado"}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </section>
          ),
      )}
    </>
  );
}

function Details() {
  return (
    <>
      <label>
        Nombre
        <Input required autoComplete="name" maxLength={NAME_MAX_LENGTH} name="name" />
      </label>
      <label>
        WhatsApp
        <Input required autoComplete="tel" type="tel" name="phone" />
      </label>
      <label className="sm:col-span-2">
        Notas (opcional)
        <Input name="notes" maxLength={NOTES_MAX_LENGTH} />
      </label>
    </>
  );
}

// The menu doesn't need the submission timeout runtime. Start downloading
// it while the guest fills in either form, before they can submit it.
function prepareSubmission() {
  void import("@/lib/with-timeout").catch(() => {});
}

function details(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  return {
    name: String(fields.get("name")),
    phone: String(fields.get("phone")),
    notes: String(fields.get("notes") || ""),
  };
}

function errorMessage(error: unknown) {
  return error instanceof ConvexError && error.data?.message
    ? String(error.data.message)
    : "No pudimos confirmar el envío. Consultá por WhatsApp antes de volver a intentarlo.";
}

function Booking({ site, clock }: { site: Profile; clock: ReturnType<typeof restaurantNow> }) {
  const { convexClient } = useRouter().options.context;
  // Let an untouched form follow midnight. Once a guest picks a date or
  // time, never move that choice to another day on their behalf.
  const [selection, setSelection] = useState<{ date: string; time: string }>();
  const date = selection?.date ?? clock.date;
  const time = selection?.time ?? "";
  const [people, setPeople] = useState(MIN_PARTY_SIZE);
  const { data: closures, isError, isFetching, refetch } = useQuery(
    convexQuery(api.bookingClosures.listUpcoming, { slug: site.slug, from: clock.date }),
  );
  const times = availableTimes(
    site,
    date,
    clock,
    closures?.find((c) => c.date === date),
  );
  const validTime = times.includes(time);
  useEffect(() => {
    if (time && !validTime) setSelection({ date, time: "" });
  }, [date, time, validTime]);
  const available = !!closures && !isError && validTime;
  const save = useMutation({
    networkMode: "always",
    mutationFn: async (customer: ReturnType<typeof details>) => {
      const { withTimeout } = await import("@/lib/with-timeout");
      const result = await withTimeout(
        convexClient.mutation(api.reservations.create, {
          ...customer,
          slug: site.slug,
          date,
          time,
          people,
        }),
        20000,
      );
      return { ...result, date, time, people };
    },
  });
  const { data: status } = useQuery(
    convexQuery(
      api.reservations.confirmation,
      save.data ? { slug: site.slug, reservationId: save.data.reservationId } : "skip",
    ),
  );
  if (save.data)
    return (
      <section className={panel + " ph-mask space-y-3"} role="status">
        <h2 className="text-xl font-semibold">Reserva confirmada</h2>
        <p>
          {formatLongDate(save.data.date)}, {save.data.time} hs · {save.data.people} personas
        </p>
        {status && ["failed", "not_configured"].includes(status.whatsappStatus) && (
          <p>
            {status.whatsappFailureReason === "country_restricted"
              ? `${COUNTRY_RESTRICTION_GUEST} Tu reserva está confirmada.`
              : "No se envió un WhatsApp. Tu reserva quedó guardada."}
          </p>
        )}
        <a className="underline" href={`https://wa.me/${site.whatsapp}`}>
          Consultar o cancelar por WhatsApp
        </a>
      </section>
    );
  return (
    <form
      className={panel + " ph-mask"}
      onFocus={prepareSubmission}
      onSubmit={(event) => {
        const customer = details(event);
        if (available && !save.isPending) save.mutate(customer);
      }}
    >
      <h2 className="mb-5 flex items-center gap-2 text-xl font-semibold">
        <CalendarDays />
        Reservá tu mesa
      </h2>
      <fieldset disabled={save.isPending} className="grid gap-4 text-sm sm:grid-cols-2">
        <label>
          Fecha
          <Input
            type="date"
            required
            min={clock.date}
            max={addDays(clock.date, BOOKING_WINDOW_DAYS)}
            value={date}
            onChange={(e) => setSelection({ date: e.target.value, time: "" })}
          />
        </label>
        <label>
          Personas
          <Input
            type="number"
            required
            min={MIN_PARTY_SIZE}
            max={MAX_PARTY_SIZE}
            value={people || ""}
            onChange={(e) => setPeople(Number(e.target.value))}
          />
        </label>
        <label className="sm:col-span-2">
          Horario
          <select
            className={select}
            required
            value={validTime ? time : ""}
            onChange={(e) => setSelection({ date, time: e.target.value })}
          >
            <option value="">
              {times.length ? "Elegí un horario" : "Sin horarios disponibles. Elegí otra fecha."}
            </option>
            {times.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <Details />
        {isError ? (
          <div role="alert" className="space-y-2 sm:col-span-2">
            <p>No pudimos verificar los horarios. Revisá tu conexión o consultanos por WhatsApp.</p>
            <Button type="button" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
              Reintentar
            </Button>
          </div>
        ) : !closures && (
          <p role="status" className="sm:col-span-2">
            Verificando horarios… Si no aparecen, consultanos por WhatsApp.
          </p>
        )}
        {save.error && (
          <p className="sm:col-span-2 text-destructive" role="alert">
            {errorMessage(save.error)}
          </p>
        )}
        <Button
          className="h-11 sm:col-span-2"
          disabled={!available || save.isPending}
          type="submit"
        >
          {save.isPending ? "Reservando…" : "Confirmar reserva"}
        </Button>
      </fieldset>
    </form>
  );
}

function Orders({ site }: { site: Profile }) {
  const { convexClient } = useRouter().options.context;
  const [lines, setLines] = useState<OrderLine[]>([]);
  const [pickupTime, setPickupTime] = useState(PICKUP_SLOTS[0]);
  const last = useRef<{ key: string; id: string }>(null);
  const save = useMutation({
    networkMode: "always",
    mutationFn: async (customer: ReturnType<typeof details>) => {
      const { withTimeout } = await import("@/lib/with-timeout");
      const input = { ...customer, slug: site.slug, lines, pickupTime };
      const key = JSON.stringify(input);
      if (last.current?.key !== key)
        last.current = { key, id: crypto.randomUUID().replaceAll("-", "") };
      return withTimeout(
        convexClient.action(api.christmasOrders.place, { ...input, requestId: last.current.id }),
        20000,
      );
    },
    onSuccess: (result) => {
      const url = "/navidad/pedido/" + result.token;
      if (result.checkoutUrl) window.history.replaceState(null, "", url);
      window.location.assign(result.checkoutUrl ?? url + "?error=checkout");
    },
  });
  return (
    <form className={panel + " ph-mask"} onFocus={prepareSubmission} onSubmit={(event) => save.mutate(details(event))}>
      <h2 className="mb-5 text-xl font-semibold">Navidad para llevar</h2>
      <fieldset
        disabled={save.isPending || save.isSuccess}
        className="grid gap-4 text-sm sm:grid-cols-2"
      >
        {COMBOS.map((c) => (
          <div className="space-y-2 border-b pb-4 sm:col-span-2" key={c.id}>
            <div className="flex justify-between gap-3 text-base font-medium">
              <span>{c.name}</span>
              {formatPrice(c.price)}
            </div>
            <details>
              <summary>{c.serves}</summary>
              {c.sections.map((s) => (
                <p key={s.title}>
                  {s.title} · {s.items.join(", ")}
                </p>
              ))}
            </details>
            <div className="grid grid-cols-2 gap-4">
              {[false, true].map((vegan) => {
                const rest = lines.filter((l) => l.combo !== c.id || l.vegan !== vegan);
                return (
                  <label key={String(vegan)}>
                    {vegan ? "Vegano" : "Original"}
                    <select
                      className={select}
                      value={
                        lines.find((l) => l.combo === c.id && l.vegan === vegan)?.quantity ?? 0
                      }
                      onChange={(e) => {
                        const quantity = Number(e.target.value);
                        setLines(quantity ? [...rest, { combo: c.id, vegan, quantity }] : rest);
                      }}
                    >
                      {Array.from({ length: MAX_QUANTITY_PER_LINE + 1 }, (_, i) => (
                        <option key={i}>{i}</option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
          </div>
        ))}
        <label className="sm:col-span-2">
          Retiro el {formatLongDate(PICKUP_DATE)}
          <select
            className={select}
            value={pickupTime}
            onChange={(e) => setPickupTime(e.target.value)}
          >
            {PICKUP_SLOTS.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <Details />
        {save.error && (
          <p role="alert" className="text-destructive sm:col-span-2">
            {errorMessage(save.error)}
          </p>
        )}
        <Button className="h-11 sm:col-span-2" type="submit" disabled={!lines.length}>
          Pagar {formatPrice(orderTotal(lines))} con Mercado Pago
        </Button>
      </fieldset>
    </form>
  );
}

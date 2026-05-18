import { createFileRoute } from '@tanstack/react-router'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/pricing')({ component: Pricing })

type Slot =
  | { kind: 'closed' }
  | { kind: 'flat'; amount: string }
  | { kind: 'weight'; amount: string }

type Price = { lunch: Slot; dinner: Slot }

const closed: Slot = { kind: 'closed' }
const flat = (amount: string): Slot => ({ kind: 'flat', amount })
const perKg = (amount: string): Slot => ({ kind: 'weight', amount })

const DAYS: Array<{ key: string; short: string; long: string }> = [
  { key: 'mon', short: 'Lun', long: 'Lunes' },
  { key: 'tue', short: 'Mar', long: 'Martes' },
  { key: 'wed', short: 'Mié', long: 'Miércoles' },
  { key: 'thu', short: 'Jue', long: 'Jueves' },
  { key: 'fri', short: 'Vie', long: 'Viernes' },
  { key: 'sat', short: 'Sáb', long: 'Sábado' },
  { key: 'sun', short: 'Dom', long: 'Domingo' },
]

// Pricing rules:
//   - Weekday lunch (Mon, Wed, Thu, Fri): pricing by weight (per kilogram).
//     Friday lunch is intentionally weekday-priced because it's still a
//     working day.
//   - Weekday dinner (Mon, Wed, Thu, Fri): flat AYCE price.
//   - Weekend lunch & dinner (Sat, Sun): flat AYCE price.
//   - Tuesday: closed all day.
type RamenItem = { name: string; small: string; big: string }

const RAMEN: Array<RamenItem> = [
  { name: 'Soja', small: '23.000', big: '28.000' },
  { name: 'Miso', small: '23.000', big: '28.000' },
  { name: 'Hongo', small: '25.000', big: '30.000' },
  { name: 'Tomate', small: '25.000', big: '30.000' },
]

type BeverageItem = {
  name: string;
  price: string;
  flavors?: Array<string>;
}

const BEVERAGES: Array<BeverageItem> = [
  { name: 'Limonada', price: '12.000' },
  { name: 'Coca Cola', price: '4.000' },
  { name: 'Aquarius', price: '4.000' },
  { name: 'Agua', price: '4.000' },
  { name: 'Leche de Coco', price: '9.500' },
  {
    name: 'Sabo OKF',
    price: '6.500',
    flavors: ['Aloe', 'Melón', 'Guaraná', 'Manzana', 'Pera'],
  },
  {
    name: 'Jugo PET',
    price: '5.000',
    flavors: ['Uva', 'Guayaba'],
  },
  {
    name: 'TQF',
    price: '3.600',
    flavors: ['Jugo de calabaza', 'Limonada con té negro'],
  },
  {
    name: 'Paolisu',
    price: '5.500',
    flavors: ['Uva', 'Uva violeta', 'Sandía', 'Ananá', 'Maracuyá', 'Durazno'],
  },
]

type DessertItem = { name: string; price: string }

const DESSERTS: Array<DessertItem> = [
  { name: 'Cheesecake común', price: '7.000' },
  { name: 'Cheesecake chocolate', price: '8.000' },
  { name: 'Cookie matcha', price: '5.000' },
  { name: 'Scon de queso', price: '5.000' },
  { name: 'Crumble de pera', price: '5.000' },
  { name: 'Brownie', price: '5.000' },
]

const PRICING: Record<string, Price> = {
  mon: { lunch: perKg('22.000'), dinner: flat('28.000') },
  tue: { lunch: closed, dinner: closed },
  wed: { lunch: perKg('22.000'), dinner: flat('28.000') },
  thu: { lunch: perKg('22.000'), dinner: flat('28.000') },
  fri: { lunch: perKg('22.000'), dinner: flat('32.000') },
  sat: { lunch: flat('32.000'), dinner: flat('32.000') },
  sun: { lunch: flat('32.000'), dinner: flat('32.000') },
}

function PriceCell({ slot }: { slot: Slot }) {
  const isClosed = slot.kind === 'closed'
  return (
    <TableCell
      className={cn(
        'border border-border px-2 py-4 text-center align-middle',
        isClosed ? 'bg-muted/60 text-muted-foreground' : 'bg-background/70',
      )}
    >
      {slot.kind === 'closed' ? (
        <span className="text-base font-semibold italic">Cerrado</span>
      ) : (
        <span className="flex flex-col items-center leading-tight">
          <span className="text-xl font-semibold tabular-nums sm:text-2xl">
            ${slot.amount}
          </span>
          {slot.kind === 'weight' && (
            <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground sm:text-xs">
              / kg
            </span>
          )}
        </span>
      )}
    </TableCell>
  )
}

function MobilePrice({ slot }: { slot: Slot }) {
  if (slot.kind === 'closed') return null
  return (
    <span className="inline-flex items-baseline gap-1">
      <span className="text-xl font-semibold tabular-nums">${slot.amount}</span>
      {slot.kind === 'weight' && (
        <span className="text-xs font-medium text-muted-foreground">/ kg</span>
      )}
    </span>
  )
}

function Pricing() {
  return (
    <div
      className="relative min-h-screen w-full bg-cover bg-center bg-no-repeat bg-fixed"
      style={{ backgroundImage: "url('/FONDO.svg')" }}
    >
      {/* Decorative logo watermark — layered above FONDO.svg but behind the content. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-center bg-no-repeat opacity-15 mix-blend-multiply"
        style={{
          backgroundImage: "url('/LOGOS  (6).svg')",
          backgroundSize: 'min(70vmin, 720px)',
        }}
      />
      <div className="relative z-10 mx-auto max-w-5xl p-8">
        <header className="mb-8 text-center">
        <h1 className="text-4xl font-bold tracking-tight">Precios</h1>
          <p className="mt-2 text-muted-foreground">
            Buffet libre — por persona. El mismo gran menú en cada servicio.
          </p>
        </header>

        {/* Desktop / tablet table */}
        <div className="hidden overflow-hidden rounded-lg border border-border bg-background/80 shadow-lg backdrop-blur-md md:block">
          <Table className="table-fixed border-collapse">
            <colgroup>
              {/* "Servicio" column is narrower; the 7 day columns share the rest equally (86% / 7 ≈ 12.2857%). */}
              <col className="w-[14%]" />
              {DAYS.map((day) => (
                <col key={day.key} className="w-[12.2857%]" />
              ))}
            </colgroup>
            <TableHeader>
              <TableRow className="bg-muted/90 hover:bg-muted/90">
                <TableHead
                  scope="col"
                  className="border border-border px-2 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground sm:text-sm"
                >
                  Servicio
                </TableHead>
                {DAYS.map((day) => {
                  const isClosed =
                    PRICING[day.key].lunch.kind === 'closed' &&
                    PRICING[day.key].dinner.kind === 'closed'
                  return (
                    <TableHead
                      key={day.key}
                      scope="col"
                      className={cn(
                        'border border-border px-2 py-3 text-center text-sm font-semibold',
                        isClosed && 'text-muted-foreground',
                      )}
                    >
                      <span className="block">{day.short}</span>
                    </TableHead>
                  )
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableHead
                  scope="row"
                  className="border border-border bg-muted/70 px-2 py-4 text-left text-sm font-medium"
                >
                  Almuerzo
                  <span className="block text-xs font-normal text-muted-foreground">
                    Mediodía
                  </span>
                </TableHead>
                {DAYS.map((day) => (
                  <PriceCell key={day.key} slot={PRICING[day.key].lunch} />
                ))}
              </TableRow>
              <TableRow>
                <TableHead
                  scope="row"
                  className="border border-border bg-muted/70 px-2 py-4 text-left text-sm font-medium"
                >
                  Cena
                  <span className="block text-xs font-normal text-muted-foreground">
                    Noche
                  </span>
                </TableHead>
                {DAYS.map((day) => (
                  <PriceCell key={day.key} slot={PRICING[day.key].dinner} />
                ))}
              </TableRow>
            </TableBody>
          </Table>
        </div>

        {/* Mobile stacked layout */}
        <div className="grid gap-3 md:hidden">
          {DAYS.map((day) => {
            const { lunch, dinner } = PRICING[day.key]
            const isClosed =
              lunch.kind === 'closed' && dinner.kind === 'closed'
            return (
              <div
                key={day.key}
                className={cn(
                  'rounded-lg border border-border p-4 shadow-md backdrop-blur-md',
                  isClosed ? 'bg-muted/70' : 'bg-background/80',
                )}
              >
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="text-lg font-semibold">{day.long}</h2>
                  {isClosed && (
                    <span className="text-sm italic text-muted-foreground">
                      Cerrado
                    </span>
                  )}
                </div>
                {!isClosed && (
                  <dl className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <dt className="text-muted-foreground">
                        Almuerzo (mediodía)
                      </dt>
                      <dd>
                        {lunch.kind === 'closed' ? (
                          <span className="text-sm italic text-muted-foreground">
                            Cerrado
                          </span>
                        ) : (
                          <MobilePrice slot={lunch} />
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Cena (noche)</dt>
                      <dd>
                        {dinner.kind === 'closed' ? (
                          <span className="text-sm italic text-muted-foreground">
                            Cerrado
                          </span>
                        ) : (
                          <MobilePrice slot={dinner} />
                        )}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            )
          })}
        </div>

        {/* Ramen section */}
        <section className="mt-10">
          <header className="mb-4 text-center">
            <h2 className="text-3xl font-bold tracking-tight">Ramen</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Disponible en tamaño chico y grande.
            </p>
          </header>

          {/* Desktop / tablet table */}
          <div className="hidden overflow-hidden rounded-lg border border-border bg-background/80 shadow-lg backdrop-blur-md sm:block">
            <Table className="table-fixed border-collapse">
              <colgroup>
                <col className="w-[40%]" />
                <col className="w-[30%]" />
                <col className="w-[30%]" />
              </colgroup>
              <TableHeader>
                <TableRow className="bg-muted/90 hover:bg-muted/90">
                  <TableHead
                    scope="col"
                    className="border border-border px-2 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground sm:text-sm"
                  >
                    Variedad
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="border border-border px-2 py-3 text-center text-sm font-semibold"
                  >
                    Chico
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="border border-border px-2 py-3 text-center text-sm font-semibold"
                  >
                    Grande
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {RAMEN.map((item) => (
                  <TableRow key={item.name}>
                    <TableHead
                      scope="row"
                      className="border border-border bg-muted/70 px-2 py-4 text-left text-sm font-medium"
                    >
                      {item.name}
                    </TableHead>
                    <PriceCell slot={flat(item.small)} />
                    <PriceCell slot={flat(item.big)} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile stacked layout */}
          <div className="grid gap-3 sm:hidden">
            {RAMEN.map((item) => (
              <div
                key={item.name}
                className="rounded-lg border border-border bg-background/80 p-4 shadow-md backdrop-blur-md"
              >
                <h3 className="mb-2 text-lg font-semibold">{item.name}</h3>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <dt className="text-muted-foreground">Chico</dt>
                    <dd>
                      <MobilePrice slot={flat(item.small)} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Grande</dt>
                    <dd>
                      <MobilePrice slot={flat(item.big)} />
                    </dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        </section>

        {/* Beverages section */}
        <section className="mt-10">
          <header className="mb-4 text-center">
            <h2 className="text-3xl font-bold tracking-tight">Bebidas</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Refrescos, jugos y más.
            </p>
          </header>

          {/* Desktop / tablet table */}
          <div className="hidden overflow-hidden rounded-lg border border-border bg-background/80 shadow-lg backdrop-blur-md sm:block">
            <Table className="table-fixed border-collapse">
              <colgroup>
                <col className="w-[70%]" />
                <col className="w-[30%]" />
              </colgroup>
              <TableHeader>
                <TableRow className="bg-muted/90 hover:bg-muted/90">
                  <TableHead
                    scope="col"
                    className="border border-border px-2 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground sm:text-sm"
                  >
                    Bebida
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="border border-border px-2 py-3 text-center text-sm font-semibold"
                  >
                    Precio
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {BEVERAGES.map((item) => (
                  <TableRow key={item.name}>
                    <TableHead
                      scope="row"
                      className="border border-border bg-muted/70 px-2 py-4 text-left text-sm font-medium align-top"
                    >
                      <span className="block">{item.name}</span>
                      {item.flavors && (
                        <span className="mt-1 block text-xs font-normal text-muted-foreground">
                          {item.flavors.join(' · ')}
                        </span>
                      )}
                    </TableHead>
                    <PriceCell slot={flat(item.price)} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile stacked layout */}
          <div className="grid gap-3 sm:hidden">
            {BEVERAGES.map((item) => (
              <div
                key={item.name}
                className="rounded-lg border border-border bg-background/80 p-4 shadow-md backdrop-blur-md"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-lg font-semibold">{item.name}</h3>
                  <MobilePrice slot={flat(item.price)} />
                </div>
                {item.flavors && (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {item.flavors.map((flavor) => (
                      <li
                        key={flavor}
                        className="rounded-full bg-muted/70 px-2 py-0.5 text-xs text-muted-foreground"
                      >
                        {flavor}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Desserts section */}
        <section className="mt-10">
          <header className="mb-4 text-center">
            <h2 className="text-3xl font-bold tracking-tight">Postres</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Para cerrar la comida con algo dulce.
            </p>
          </header>

          {/* Desktop / tablet table */}
          <div className="hidden overflow-hidden rounded-lg border border-border bg-background/80 shadow-lg backdrop-blur-md sm:block">
            <Table className="table-fixed border-collapse">
              <colgroup>
                <col className="w-[70%]" />
                <col className="w-[30%]" />
              </colgroup>
              <TableHeader>
                <TableRow className="bg-muted/90 hover:bg-muted/90">
                  <TableHead
                    scope="col"
                    className="border border-border px-2 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground sm:text-sm"
                  >
                    Postre
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="border border-border px-2 py-3 text-center text-sm font-semibold"
                  >
                    Precio
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {DESSERTS.map((item) => (
                  <TableRow key={item.name}>
                    <TableHead
                      scope="row"
                      className="border border-border bg-muted/70 px-2 py-4 text-left text-sm font-medium"
                    >
                      {item.name}
                    </TableHead>
                    <PriceCell slot={flat(item.price)} />
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile stacked layout */}
          <div className="grid gap-3 sm:hidden">
            {DESSERTS.map((item) => (
              <div
                key={item.name}
                className="rounded-lg border border-border bg-background/80 p-4 shadow-md backdrop-blur-md"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-lg font-semibold">{item.name}</h3>
                  <MobilePrice slot={flat(item.price)} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <footer className="mt-6 space-y-1 rounded-md bg-background/70 p-3 text-sm text-muted-foreground backdrop-blur-sm">
          <p>* Precios en pesos, impuestos no incluidos.</p>
          <p>
            * Los almuerzos de lunes, miércoles, jueves y viernes se cobran
            por peso (por kilogramo).
          </p>
          <p>
            * El almuerzo del viernes mantiene el precio de día laborable, ya
            que el viernes al mediodía sigue siendo un día de trabajo.
          </p>
          <p>* Cerramos todo el día los martes.</p>
        </footer>
      </div>
    </div>
  )
}

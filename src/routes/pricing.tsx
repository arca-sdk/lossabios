import { createFileRoute } from '@tanstack/react-router'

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
    <td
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
    </td>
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
      className="min-h-screen w-full bg-cover bg-center bg-no-repeat bg-fixed"
      style={{ backgroundImage: "url('/FONDO.svg')" }}
    >
      <div className="mx-auto max-w-5xl p-8">
        <header className="mb-8 text-center">
        <h1 className="text-4xl font-bold tracking-tight">Precios</h1>
          <p className="mt-2 text-muted-foreground">
            Buffet libre — por persona. El mismo gran menú en cada servicio.
          </p>
        </header>

        {/* Desktop / tablet table */}
        <div className="hidden overflow-hidden rounded-lg border border-border bg-background/80 shadow-lg backdrop-blur-md sm:block">
          <table className="w-full table-fixed border-collapse">
            <colgroup>
              {/* "Servicio" column is narrower; the 7 day columns share the rest equally (86% / 7 ≈ 12.2857%). */}
              <col className="w-[14%]" />
              {DAYS.map((day) => (
                <col key={day.key} className="w-[12.2857%]" />
              ))}
            </colgroup>
            <thead>
              <tr className="bg-muted/90">
                <th
                  scope="col"
                  className="border border-border px-2 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground sm:text-sm"
                >
                  Servicio
                </th>
                {DAYS.map((day) => {
                  const isClosed =
                    PRICING[day.key].lunch.kind === 'closed' &&
                    PRICING[day.key].dinner.kind === 'closed'
                  return (
                    <th
                      key={day.key}
                      scope="col"
                      className={cn(
                        'border border-border px-2 py-3 text-center text-sm font-semibold',
                        isClosed && 'text-muted-foreground',
                      )}
                    >
                      <span className="block">{day.short}</span>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th
                  scope="row"
                  className="border border-border bg-muted/70 px-2 py-4 text-left text-sm font-medium"
                >
                  Almuerzo
                  <span className="block text-xs font-normal text-muted-foreground">
                    Mediodía
                  </span>
                </th>
                {DAYS.map((day) => (
                  <PriceCell key={day.key} slot={PRICING[day.key].lunch} />
                ))}
              </tr>
              <tr>
                <th
                  scope="row"
                  className="border border-border bg-muted/70 px-2 py-4 text-left text-sm font-medium"
                >
                  Cena
                  <span className="block text-xs font-normal text-muted-foreground">
                    Noche
                  </span>
                </th>
                {DAYS.map((day) => (
                  <PriceCell key={day.key} slot={PRICING[day.key].dinner} />
                ))}
              </tr>
            </tbody>
          </table>
        </div>

        {/* Mobile stacked layout */}
        <div className="grid gap-3 sm:hidden">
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
            <table className="w-full table-fixed border-collapse">
              <colgroup>
                <col className="w-[40%]" />
                <col className="w-[30%]" />
                <col className="w-[30%]" />
              </colgroup>
              <thead>
                <tr className="bg-muted/90">
                  <th
                    scope="col"
                    className="border border-border px-2 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground sm:text-sm"
                  >
                    Variedad
                  </th>
                  <th
                    scope="col"
                    className="border border-border px-2 py-3 text-center text-sm font-semibold"
                  >
                    Chico
                  </th>
                  <th
                    scope="col"
                    className="border border-border px-2 py-3 text-center text-sm font-semibold"
                  >
                    Grande
                  </th>
                </tr>
              </thead>
              <tbody>
                {RAMEN.map((item) => (
                  <tr key={item.name}>
                    <th
                      scope="row"
                      className="border border-border bg-muted/70 px-2 py-4 text-left text-sm font-medium"
                    >
                      {item.name}
                    </th>
                    <PriceCell slot={flat(item.small)} />
                    <PriceCell slot={flat(item.big)} />
                  </tr>
                ))}
              </tbody>
            </table>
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

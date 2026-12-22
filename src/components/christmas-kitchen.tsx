import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatClosureDay } from "@/lib/booking-closures";
import {
  kitchenTotals,
  type KitchenOrder,
  type PickupDay,
} from "@/lib/christmas-orders";

export function ChristmasKitchen({ days }: { days: PickupDay<KitchenOrder>[] }) {
  const pending = days
    .map(({ date, slots, orders }) => ({ date, slots, totals: kitchenTotals(orders) }))
    .filter(({ totals }) => totals.length > 0);

  if (pending.length === 0) {
    return <p className="text-sm text-muted-foreground">No hay pedidos para preparar.</p>;
  }

  return pending.map(({ date, slots, totals }) => {
    const title = `Retiro el ${formatClosureDay(date)}`;
    return (
      <Card key={date} className="pb-0">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <Table aria-label={title} className="tabular-nums">
          <TableHeader className="bg-muted/50 text-xs">
            <TableRow>
              <TableHead scope="col" className="w-20 pl-4 sm:w-24">Retiro</TableHead>
              <TableHead scope="col" className="border-l px-3 sm:px-4">Detalle</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {slots.map(({ time, orders }) => {
              const remaining = kitchenTotals(orders);
              if (remaining.length === 0) return null;
              return (
                <TableRow key={time}>
                  <TableHead scope="row" className="pl-4 text-base font-semibold">
                    <time dateTime={`${date}T${time}`}>{time}</time>
                  </TableHead>
                  <MenuQuantities totals={remaining} />
                </TableRow>
              );
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableHead scope="row" className="pl-4 font-semibold">Total</TableHead>
              <MenuQuantities totals={totals} />
            </TableRow>
          </TableFooter>
        </Table>
      </Card>
    );
  });
}

function MenuQuantities({ totals }: { totals: ReturnType<typeof kitchenTotals> }) {
  return (
    <TableCell className="border-l px-3 whitespace-normal sm:px-4">
      <ul className="space-y-0.5">
        {totals.map(({ name, quantity }) => (
          <li key={name} className="flex gap-1">
            <strong className="whitespace-nowrap">{quantity} ×</strong>{" "}
            {name}
          </li>
        ))}
      </ul>
    </TableCell>
  );
}

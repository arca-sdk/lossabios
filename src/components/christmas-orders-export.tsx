import type { FunctionReturnType } from "convex/server";
import { ChevronDown, Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { groupByPickup, paymentLabel } from "@/lib/christmas-orders";
import type { api } from "../../convex/_generated/api";
import { COMBOS, formatPrice, lineName, orderTotal, type ComboId } from "../../convex/lib/christmasMenu";
import { couponOffered } from "../../convex/lib/christmasPickup";
import { restaurantNow } from "../../convex/lib/reservationRules";

type Order = FunctionReturnType<typeof api.christmasOrders.list>[number];

const fileNames: Record<ComboId, string> = {
  sushi: "sushi",
  chino: "taiwanes",
  bombay: "sabia-picada",
};

const allVariants = COMBOS.flatMap(({ id: combo }) => [
  { combo, vegan: false },
  { combo, vegan: true },
]);

function csvRow(values: Array<string | number | undefined>) {
  return values.map((value) => {
    if (typeof value === "number") return String(value);
    if (!value) return "";
    // Keep spreadsheet formulas inert and international phone numbers as text.
    const prefix = /^\s*[=+@-]/.test(value) ? "'" : "";
    return `"${prefix}${value.replaceAll('"', '""')}"`;
  }).join(",");
}

/** Only the order total is stored. Don't guess the split if prices changed. */
function menuSubtotal(order: Order, menu: ComboId) {
  const lines = order.lines.filter((line) => line.combo === menu);
  if (lines.length === order.lines.length) return order.total;
  if (orderTotal(order.lines) === order.total) return orderTotal(lines);
}

function hasMenu(order: Order, menu: ComboId) {
  return order.lines.some((line) => line.combo === menu);
}

/** One row per matching order, even when it includes both versions. */
function ordersCsv(orders: readonly Order[], includeVoucher: boolean, menu?: ComboId) {
  const variants = menu ? allVariants.filter(({ combo }) => combo === menu) : allVariants;
  const rows = [csvRow([
    "Pedido", "Hora de retiro", "Nombre", "WhatsApp",
    ...variants.map(lineName),
    "Notas", ...(includeVoucher ? ["Voucher 2x1"] : []),
    ...(menu ? ["Subtotal del menú (ARS)", "Total del pedido (ARS)"] : ["Total (ARS)"]),
    "Medio de pago", "Estado del pago",
  ])];

  for (const day of groupByPickup(orders)) {
    for (const order of day.orders) {
      if (menu && !hasMenu(order, menu)) continue;
      rows.push(csvRow([
        order.number,
        order.pickup.time,
        order.name,
        order.phone,
        ...variants.map(({ combo, vegan }) =>
          order.lines.find((line) => line.combo === combo && line.vegan === vegan)?.quantity ?? 0,
        ),
        order.notes,
        ...(includeVoucher ? [order.status === "active" && couponOffered(order._creationTime) ? "Sí" : "No"] : []),
        ...(menu ? [menuSubtotal(order, menu)] : []),
        order.total,
        order.paymentMethod === "transfer" ? "Manual" : "Mercado Pago",
        paymentLabel(order.paymentMethod, order.paymentStatus),
      ]));
    }
  }

  // UTF-8 signature for Excel, including names and notes in either language.
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

export function ChristmasOrdersExport({
  orders,
  includeVoucher,
}: {
  orders: readonly Order[];
  includeVoucher: boolean;
}) {
  function download(menu?: ComboId) {
    const file = new Blob([ordersCsv(orders, includeVoucher, menu)], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    const prefix = menu ? `pedidos-navidad-${fileNames[menu]}` : "pedidos-navidad";
    link.download = `${prefix}-${restaurantNow().date}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={!orders.length}
        render={<Button type="button" variant="outline" />}
      >
        <Download aria-hidden />
        Exportar CSV
        <ChevronDown aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto max-w-[calc(100vw-2rem)] [&_[role=menuitem]]:py-2">
        <DropdownMenuItem onClick={() => download()}>Todos los pedidos</DropdownMenuItem>
        <DropdownMenuSeparator />
        {COMBOS.map(({ id, name, price }) => (
          <DropdownMenuItem
            key={id}
            disabled={!orders.some((order) => hasMenu(order, id))}
            onClick={() => download(id)}
          >
            {name}
            <span className="ml-auto pl-3 text-muted-foreground">{formatPrice(price)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

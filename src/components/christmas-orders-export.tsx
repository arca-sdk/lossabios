import type { FunctionReturnType } from "convex/server";
import { Download } from "lucide-react";

import { CONFIRMATION_MARKS } from "@/components/confirmation-mark";
import { Button } from "@/components/ui/button";
import { groupByPickup, orderStage, paymentLabel } from "@/lib/christmas-orders";
import type { api } from "../../convex/_generated/api";
import { COMBOS, lineName } from "../../convex/lib/christmasMenu";
import { couponOffered } from "../../convex/lib/christmasPickup";
import { RESTAURANT_UTC_OFFSET_MINUTES, restaurantNow } from "../../convex/lib/reservationRules";

type Order = FunctionReturnType<typeof api.christmasOrders.list>[number];

const variants = COMBOS.flatMap(({ id: combo }) => [
  { combo, vegan: false },
  { combo, vegan: true },
]);

const refunds = { requested: "Solicitada", accepted: "Aceptada", failed: "Fallida" };

function statusLabel(order: Order) {
  switch (orderStage(order)) {
    case "cancelled":
      return "Cancelado";
    case "checkout":
      return "Sin pagar en Mercado Pago";
    case "active":
      return order.pickedUpAt === undefined ? "Para preparar" : "Entregado";
  }
}

function localTime(ms?: number) {
  if (ms === undefined) return "";
  const local = new Date(ms + RESTAURANT_UTC_OFFSET_MINUTES * 60_000);
  return local.toISOString().slice(0, 16).replace("T", " ");
}

function csvRow(values: Array<string | number | undefined>) {
  return values.map((value) => {
    if (typeof value === "number") return String(value);
    if (!value) return "";
    // Keep spreadsheet formulas inert and international phone numbers as text.
    const prefix = /^\s*[=+@-]/.test(value) ? "'" : "";
    return `"${prefix}${value.replaceAll('"', '""')}"`;
  }).join(",");
}

/** One row per order, so totals can be summed even for mixed orders. */
function ordersCsv(orders: readonly Order[]) {
  const rows = [csvRow([
    "Pedido", "Estado", "Fecha de retiro", "Hora de retiro", "Nombre", "WhatsApp",
    ...variants.map(lineName),
    "Notas", "Voucher 2x1", "Total (ARS)", "Medio de pago", "Estado del pago",
    "Pagos recibidos", "Solicitud de devolución", "Confirmación por WhatsApp",
    "Origen", "Creado", "Pago manual recibido", "Entregado", "Cancelado",
  ])];

  for (const day of groupByPickup(orders)) {
    for (const order of day.orders) {
      const confirmation = order.whatsapp?.status;
      rows.push(csvRow([
        order.number,
        statusLabel(order),
        order.pickup.date,
        order.pickup.time,
        order.name,
        order.phone,
        ...variants.map(({ combo, vegan }) =>
          order.lines.find((line) => line.combo === combo && line.vegan === vegan)?.quantity ?? 0,
        ),
        order.notes,
        order.status === "active" && couponOffered(order._creationTime) ? "Sí" : "No",
        order.total,
        order.paymentMethod === "transfer" ? "Manual" : "Mercado Pago",
        paymentLabel(order.paymentMethod, order.paymentStatus),
        order.timesPaid,
        order.refund && refunds[order.refund.status],
        confirmation === "skipped" ? "No se envió" : confirmation && CONFIRMATION_MARKS[confirmation].label,
        order.addedByStaff ? "Equipo" : "/navidad",
        localTime(order._creationTime),
        localTime(order.transferPaidAt),
        localTime(order.pickedUpAt),
        localTime(order.cancelledAt),
      ]));
    }
  }

  // UTF-8 signature for Excel, including names and notes in either language.
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

export function ChristmasOrdersExport({ orders }: { orders: readonly Order[] }) {
  function download() {
    const file = new Blob([ordersCsv(orders)], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = `pedidos-navidad-${restaurantNow().date}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return (
    <Button type="button" variant="outline" disabled={!orders.length} onClick={download}>
      <Download aria-hidden />
      Exportar CSV
    </Button>
  );
}

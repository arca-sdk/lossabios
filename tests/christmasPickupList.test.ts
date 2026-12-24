// @vitest-environment jsdom
import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/admin._authed._admin.navidad";

vi.mock("convex/react", () => ({ useConvexAuth: () => ({ isAuthenticated: true }) }));
vi.mock("@convex-dev/react-query", () => ({
  convexQuery: () => ({ queryKey: ["orders"], queryFn: vi.fn(), enabled: false }),
  useConvexMutation: () => vi.fn(),
}));

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const order = {
  _id: "order",
  _creationTime: Date.UTC(2026, 11, 10),
  number: 14,
  name: "Ana",
  phone: "5491112345678",
  pickup: { date: "2026-12-24", time: "16:30" },
  status: "active",
  paymentStatus: "paid",
  paymentMethod: "mercadopago",
  lines: [{ combo: "sushi", quantity: 2, vegan: false }],
  total: 150000,
  notes: "Retira Valeria",
  whatsapp: { status: "read" },
};

async function renderPickup(
  orders: Array<typeof order & { pickedUpAt?: number }>,
  path = "/admin/navidad",
  isPrimary = true,
) {
  const client = new QueryClient();
  client.setQueryData(["orders"], orders);
  // Mount just the Christmas route, without the authenticated layouts.
  const root = createRootRoute({ beforeLoad: () => ({ isPrimary }) });
  Object.assign(Route.options, { getParentRoute: () => root, path: "/admin/navidad" });
  const router = createRouter({
    routeTree: root.addChildren([Route]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(createElement(QueryClientProvider, {
    client,
    children: createElement(RouterProvider, { router }),
  }));
  return client;
}

it.each([
  ["mercadopago", "Pagado con Mercado Pago"],
  ["transfer", "Pago manual recibido"],
] as const)("identifies a paid %s order with details closed", async (method, label) => {
  await renderPickup([{ ...order, paymentMethod: method }]);
  expect(screen.getByRole("button", { name: "Detalles", expanded: false })).toBeTruthy();
  expect(screen.getByText(label)).toBeTruthy();
});

it("marks only active orders placed before the local 2x1 cutoff with details closed", async () => {
  const cutoff = Date.parse("2026-12-14T00:00:00-03:00");
  await renderPickup([
    { ...order, _creationTime: cutoff - 1 },
    { ...order, _id: "late", number: 15, name: "Luis", _creationTime: cutoff },
    { ...order, _id: "cancelled", number: 16, name: "Eva", status: "cancelled" },
  ]);

  const row = within(screen.getByText("Voucher 2x1").closest("li")!);
  expect(row.getByText(/#14 · Ana/)).toBeTruthy();
  expect(row.getByRole("button", { name: "Detalles", expanded: false })).toBeTruthy();
});

it("opens a separate WhatsApp draft with each paid pickup's current details", async () => {
  await renderPickup([
    {
      ...order,
      name: "Ana Díaz",
      phone: "+5491112345678",
      notes: "Retira Valeria & Juan\n不要加鹽",
      lines: [...order.lines, { combo: "chino", quantity: 1, vegan: true }],
      total: 400000,
    },
    {
      ...order,
      _id: "other",
      number: 15,
      name: "Luis",
      phone: "+5491187654321",
      pickup: { date: "2026-12-24", time: "17:15" },
      paymentMethod: "transfer",
      _creationTime: Date.UTC(2026, 11, 16),
      notes: "",
    },
  ]);
  const links = screen.getAllByRole<HTMLAnchorElement>("link", { name: "Recordar retiro por WhatsApp" });
  expect(links).toHaveLength(2);
  const [first, second] = links.map((link) => new URL(link.href));
  expect(first.origin + first.pathname).toBe("https://api.whatsapp.com/send/");
  expect(first.searchParams.get("phone")).toBe("5491112345678");
  expect(first.searchParams.get("text")).toBe([
    "¡Hola, Ana! Te recordamos el horario para retirar tu pedido navideño en Los Sabios.",
    "",
    "*Retiro:* jueves 24/12/2026 a las 16:30 hs",
    "*Dirección:* Av. Corrientes 3733, CABA",
    "",
    "*Pedido a nombre de Ana Díaz*",
    "• 2 × Menú navideño de sushi",
    "• 1 × Menú navideño taiwanés (versión vegana)",
    "• Voucher 2x1",
    "Notas: Retira Valeria & Juan\n不要加鹽",
    "*Total:* $400.000 · Pagado con Mercado Pago",
    "",
    "¡Te esperamos! 🎄",
  ].join("\n"));
  expect(second.searchParams.get("phone")).toBe("5491187654321");
  const message = second.searchParams.get("text");
  expect(message).toContain("Luis");
  expect(message).toContain("17:15 hs");
  expect(message).toContain("$150.000 · Pago recibido");
  expect(message).not.toMatch(/Voucher|Notas|Ana/);
});

it("omits pickup reminders for collected, cancelled and unpaid orders", async () => {
  await renderPickup([
    { ...order, pickedUpAt: 123 },
    { ...order, _id: "cancelled", status: "cancelled" },
    { ...order, _id: "checkout", paymentStatus: "unpaid" },
    { ...order, _id: "manual", paymentMethod: "transfer", paymentStatus: "unpaid" },
  ]);
  expect(screen.queryByRole("link", { name: "Recordar retiro por WhatsApp" })).toBeNull();
});

it("shows the agreed time, total and pickup notes even with order details closed", async () => {
  await renderPickup([order]);
  expect(screen.getByText("16:30").closest("h2")).toBeTruthy();
  expect(screen.getByText("$150.000")).toBeTruthy();
  expect(screen.getByText(/Retira Valeria/)).toBeTruthy();
  expect(screen.queryByText("Leída")).toBeNull();
  const details = screen.getByRole("button", { name: "Detalles" });
  fireEvent.click(details);
  expect(screen.getByText("Leída")).toBeTruthy();
  expect(screen.getByText("$150.000")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Editar notas" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Retira Luis" } });
  fireEvent.click(details);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.getByText(/Retira Valeria/)).toBeTruthy();
  fireEvent.click(details);
  expect(screen.getByDisplayValue("Retira Luis")).toBeTruthy();
});

it("switches to quantities by pickup time and updates them as orders are picked up", async () => {
  const client = await renderPickup([order]);
  fireEvent.click(screen.getByRole("link", { name: "Cocina" }));
  const table = await screen.findByRole("table", { name: "Retiro el jueves 24/12" });
  expect(screen.queryByText(/Ana/)).toBeNull();
  expect(screen.queryByText(/Retira Valeria/)).toBeNull();
  expect(within(table).getByRole("rowheader", { name: "16:30" })).toBeTruthy();

  client.setQueryData(["orders"], [{ ...order, pickedUpAt: Date.now() }]);
  expect(await screen.findByText("No hay pedidos para preparar.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: "Pedidos" }));
  expect(await screen.findByText("Marcar como no retirado")).toBeTruthy();
});

it("links the kitchen reminder to the notes in Pedidos", async () => {
  await renderPickup([order], "/admin/navidad?vista=cocina");
  expect(screen.queryByRole("button", { name: "Exportar CSV" })).toBeNull();
  const reminder = screen.getByRole("note");
  expect(reminder.textContent).toContain("Algunos clientes pidieron cambios");
  fireEvent.click(within(reminder).getByRole("link", { name: /revisá las notas/ }));
  expect(await screen.findByText(/Retira Valeria/)).toBeTruthy();
  expect(screen.queryByRole("note")).toBeNull();
});

it("keeps days and versions separate, counting only the orders to prepare", async () => {
  const early = { date: "2026-12-24", time: "11:15" };
  await renderPickup([
    order,
    { ...order, pickup: early, paymentMethod: "transfer", paymentStatus: "unpaid" },
    {
      ...order,
      pickup: early,
      lines: [
        { combo: "sushi", quantity: 1, vegan: false },
        { combo: "sushi", quantity: 2, vegan: true },
      ],
    },
    { ...order, pickup: early, pickedUpAt: 123 },
    { ...order, paymentStatus: "unpaid" },
    { ...order, status: "cancelled" },
    { ...order, pickup: { ...early, date: "2026-12-23" } },
    { ...order, pickup: { ...early, date: "2026-12-22" }, pickedUpAt: 123 },
  ], "/admin/navidad?vista=cocina");

  const tables = screen.getAllByRole("table");
  expect(tables).toHaveLength(2);
  expect(tables[0].getAttribute("aria-label")).toBe("Retiro el miércoles 23/12");
  const rows = within(tables[1]).getAllByRole<HTMLTableRowElement>("row");
  const contents = rows.map((row) =>
    Array.from(row.cells, (cell) => {
      const items = within(cell).queryAllByRole("listitem");
      return items.length ? items.map((item) => item.textContent) : cell.textContent;
    }),
  );
  expect(contents).toEqual([
    ["Retiro", "Detalle"],
    ["11:15", ["3 × Menú navideño de sushi", "2 × Menú navideño de sushi (versión vegana)"]],
    ["16:30", ["2 × Menú navideño de sushi"]],
    ["Total", ["5 × Menú navideño de sushi", "2 × Menú navideño de sushi (versión vegana)"]],
  ]);
});

it("shows the full menu names and vegan versions for each pickup and day", async () => {
  await renderPickup([
    {
      ...order,
      lines: [
        { combo: "chino", quantity: 1, vegan: false },
        { combo: "chino", quantity: 3, vegan: true },
        { combo: "bombay", quantity: 2, vegan: false },
        { combo: "bombay", quantity: 1, vegan: true },
      ],
    },
  ], "/admin/navidad?vista=cocina");

  const lists = screen.getAllByRole("list");
  expect(lists).toHaveLength(2);
  for (const list of lists) {
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "1 × Menú navideño taiwanés",
      "3 × Menú navideño taiwanés (versión vegana)",
      "2 × Sabia picada navideña",
      "1 × Sabia picada navideña (versión vegana)",
    ]);
  }
});

it("disables the CSV export when there are no orders", async () => {
  await renderPickup([]);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Exportar CSV" }).disabled).toBe(true);
});

async function downloadCsv(name: string | RegExp, menu?: string) {
  fireEvent.click(screen.getByRole("button", { name: "Exportar CSV" }));
  const item = await screen.findByRole("menuitem", { name });
  const createUrl = vi.fn((_file: Blob) => "blob:orders");
  const revokeUrl = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = createUrl;
    static revokeObjectURL = revokeUrl;
  });
  vi.useFakeTimers();
  try {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    fireEvent.click(item);
    const prefix = menu ? `pedidos-navidad-${menu}` : "pedidos-navidad";
    expect(click.mock.contexts[0]).toMatchObject({
      download: expect.stringMatching(new RegExp(`^${prefix}-\\d{4}-\\d{2}-\\d{2}\\.csv$`)),
      href: "blob:orders",
    });
    const file = createUrl.mock.calls[0][0];
    expect(file.type).toBe("text/csv;charset=utf-8");
    vi.advanceTimersByTime(1000);
    expect(revokeUrl).toHaveBeenCalledWith("blob:orders");
    return file.text();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
}

it("downloads all orders by pickup with one row per order and quantities by version", async () => {
  const mixed = {
    ...order,
    name: 'Gómez, "Ana"',
    phone: "+5491112345678",
    notes: "Sin sal\n不要加鹽",
    lines: [
      ...order.lines,
      { combo: "chino", quantity: 1, vegan: true },
    ],
    total: 400000,
    timesPaid: 1,
    addedByStaff: true,
    paymentMethod: "transfer",
    pickedUpAt: Date.parse("2026-12-24T19:35:00Z"),
  };
  const unpaid = {
    ...order,
    _id: "unpaid",
    number: 15,
    pickup: { ...order.pickup, time: "15:00" },
    paymentStatus: "unpaid",
    paymentUrl: "https://example.com/private-link",
    name: "=1+1",
    notes: " @contacto",
  };
  await renderPickup([mixed, unpaid, { ...order, _id: "cancelled", number: 16, status: "cancelled" }]);

  const csv = await downloadCsv("Todos los pedidos");
  expect(csv).not.toContain("private-link");
  const [header, first, second, third, end] = csv.split("\r\n");
  expect(header).toBe([
    '"Pedido","Hora de retiro","Nombre","WhatsApp"',
    '"Menú navideño de sushi","Menú navideño de sushi (versión vegana)"',
    '"Menú navideño taiwanés","Menú navideño taiwanés (versión vegana)"',
    '"Sabia picada navideña","Sabia picada navideña (versión vegana)"',
    '"Notas","Voucher 2x1","Total (ARS)","Medio de pago","Estado del pago"',
  ].join(","));
  expect(first).toContain(`15,"15:00","'=1+1"`);
  expect(first).toContain(`"' @contacto"`);
  expect(second).toBe(
    `14,"16:30","Gómez, ""Ana""","'+5491112345678",2,0,0,1,0,0,` +
    '"Sin sal\n不要加鹽","Sí",400000,"Manual","Pago manual recibido"',
  );
  expect(third).toContain('16,"16:30","Ana"');
  expect(third).toContain('"No",150000');
  expect(end).toBe("");
});

it.each([
  ["Menú navideño de sushi", "sushi", "2,1", 225000],
  ["Menú navideño taiwanés", "taiwanes", "0,1", 250000],
  ["Sabia picada navideña", "sabia-picada", "2,0", 150000],
] as const)("exports only matching orders and both versions of %s", async (name, file, quantities, subtotal) => {
  const mixed = {
    ...order,
    lines: [
      ...order.lines,
      { combo: "sushi", quantity: 1, vegan: true },
      { combo: "chino", quantity: 1, vegan: true },
      { combo: "bombay", quantity: 2, vegan: false },
    ],
    total: 625000,
  };
  const unrelated = {
    ...order,
    _id: "other",
    number: 15,
    lines: [{ combo: file === "sushi" ? "bombay" : "sushi", quantity: 2, vegan: false }],
  };
  await renderPickup([mixed, unrelated]);

  const csv = await downloadCsv(new RegExp(name), file);
  const rows = csv.trimEnd().split("\r\n");
  expect(rows).toHaveLength(2);
  expect(rows[0]).toBe([
    '"Pedido","Hora de retiro","Nombre","WhatsApp"',
    `"${name}","${name} (versión vegana)"`,
    '"Notas","Voucher 2x1","Subtotal del menú (ARS)","Total del pedido (ARS)"',
    '"Medio de pago","Estado del pago"',
  ].join(","));
  expect(rows[1]).toBe(
    `14,"16:30","Ana","5491112345678",${quantities},"Retira Valeria","Sí",${subtotal},625000,` +
    '"Mercado Pago","Pagado con Mercado Pago"',
  );
});

it("disables menu exports without matches and shows the Taiwanese menu price", async () => {
  await renderPickup([order]);
  fireEvent.click(screen.getByRole("button", { name: "Exportar CSV" }));
  const taiwanese = await screen.findByRole("menuitem", { name: /taiwanés.*\$250\.000/ });
  expect(taiwanese.getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByRole("menuitem", { name: /Sabia picada/ }).getAttribute("aria-disabled")).toBe("true");
});

it("preserves recorded totals and leaves an unknown mixed-order subtotal blank", async () => {
  await renderPickup([
    { ...order, total: 120000 },
    {
      ...order,
      _id: "mixed",
      number: 15,
      lines: [...order.lines, { combo: "bombay", quantity: 1, vegan: false }],
      total: 195000,
      status: "cancelled",
    },
  ]);
  const csv = await downloadCsv(/sushi/, "sushi");
  const [, single, mixed] = csv.split("\r\n");
  expect(single).toContain('"Sí",120000,120000,');
  expect(mixed).toContain('15,"16:30","Ana"');
  expect(mixed).toContain('"No",,195000,');
});

it("keeps the public restaurant's voucher and ordering link off another restaurant's list", async () => {
  await renderPickup([order], "/admin/navidad", false);
  expect(screen.getByText(/#14 · Ana/)).toBeTruthy();
  expect(screen.queryByText("Voucher 2x1")).toBeNull();
  expect(screen.queryByRole("link", { name: "/navidad" })).toBeNull();
  const reminder = screen.getByRole<HTMLAnchorElement>("link", { name: "Recordar retiro por WhatsApp" });
  expect(new URL(reminder.href).searchParams.get("text")).not.toMatch(/Los Sabios|Corrientes|Voucher/);
  const csv = await downloadCsv("Todos los pedidos");
  expect(csv).not.toContain("Voucher 2x1");
  expect(csv).not.toContain('"Sí"');
});

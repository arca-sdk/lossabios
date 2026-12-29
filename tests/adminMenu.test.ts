// @vitest-environment jsdom
import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_MENU, EMPTY_MENU } from "../convex/lib/menu";
import { Route } from "@/routes/admin._authed._admin.menu";

const { save, upload, remove } = vi.hoisted(() => ({
  save: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("convex/react", () => ({ useConvexAuth: () => ({ isAuthenticated: true }) }));
vi.mock("@convex-dev/react-query", () => ({
  convexQuery: () => ({ queryKey: ["menu"], enabled: false }),
  useConvexMutation: () => save,
}));
vi.mock("@/lib/menu-photo-upload", () => ({
  uploadMenuPhoto: upload,
  deleteUnusedPhotos: remove,
  photoUploadMessage: () => "Error al subir la foto",
}));

async function openMenu(content = DEFAULT_MENU) {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const client = new QueryClient();
  client.setQueryData(["menu"], { content, version: 3, updatedAt: null });
  const root = createRootRoute({ beforeLoad: () => ({ isPrimary: true }) });
  Object.assign(Route.options, { getParentRoute: () => root, path: "/admin/menu" });
  const router = createRouter({
    routeTree: root.addChildren([Route]),
    history: createMemoryHistory({ initialEntries: ["/admin/menu"] }),
  });
  await router.load();
  render(createElement(QueryClientProvider, { client }, createElement(RouterProvider, { router })));
  await screen.findByRole("searchbox");
  return client;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
const search = (value: string) =>
  fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
const fill = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });

const expand = (name: RegExp) =>
  fireEvent.click(screen.getByRole("button", { name, expanded: false }));

function drag(from: HTMLElement, to: HTMLElement, cancel = false) {
  // Give the real pointer sensor and collision detector the layout jsdom lacks.
  const list = from.closest("ul")!;
  const rows = Array.from(list.children);
  vi.spyOn(list, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 340, 72 * rows.length));
  rows.forEach((row, i) => {
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 72 * i, 340, 72));
  });
  const start = from.closest("li")!.getBoundingClientRect().top + 36;
  const end = to.closest("li")!.getBoundingClientRect().top + 36;
  const pointer = { isPrimary: true, pointerId: 1, pointerType: "touch", button: 0, clientX: 20 };
  fireEvent.pointerDown(from, { ...pointer, clientY: start });
  fireEvent.pointerMove(document, { ...pointer, clientY: start + 10 });
  fireEvent.pointerMove(document, { ...pointer, clientY: end });
  // Finish the sensor's post-drag click suppression before the next interaction.
  vi.useFakeTimers();
  try {
    if (cancel) fireEvent.pointerCancel(document, pointer);
    else fireEvent.pointerUp(document, { ...pointer, clientY: end });
    act(() => vi.runOnlyPendingTimers());
  } finally {
    vi.useRealTimers();
  }
}

it("drags dishes directly on their grips and saves the reordered draft with other edits", async () => {
  await openMenu();
  tab("Ramen");
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByText("Reordenar")).toBeNull();
  expand(/Miso/);
  fireEvent.click(screen.getByRole("switch", { name: "Disponible · Miso" }));
  fireEvent.click(screen.getByRole("button", { name: /Miso/, expanded: true }));
  drag(button("Mover Miso"), button("Mover Tomate"));
  expect(screen.getAllByRole("listitem")[3].textContent).toContain("Miso");
  expect(screen.queryByRole("switch")).toBeNull();
  tab("Planchas");
  click("Mover Tofu a la plancha");
  click("Mover Melena de León a la plancha");
  click("Guardar menú");
  const expected = structuredClone(DEFAULT_MENU);
  expected.ramen[1].outOfStock = true;
  expected.ramen.push(...expected.ramen.splice(1, 1));
  expected.planchas.unshift(expected.planchas.pop()!);
  await waitFor(() => expect(save.mock.calls[0]?.[0]).toEqual({ content: expected, version: 3 }));
});

it("cancels a touch drag without opening a row or dirtying the menu", async () => {
  await openMenu();
  tab("Ramen");
  drag(button("Mover Miso"), button("Mover Tomate"), true);
  expect(screen.getAllByRole("listitem")[1].textContent).toContain("Miso");
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.queryByText("Guardar menú")).toBeNull();
});

it("drags a flavor only within its drink and moves the whole drink with its photos", async () => {
  await openMenu();
  tab("Bebidas");
  expand(/Gaseosas y agua/);
  drag(button(/Mover Coca-Cola Zero/), button(/Mover Coca-Cola Sabor Original/));
  expect(screen.getAllByRole("switch")[0].getAttribute("aria-label")).toContain("Coca-Cola Zero");
  const drink = button(/Mover Gaseosas y agua/);
  fireEvent.keyDown(drink, { key: "ArrowDown" });
  expect(document.activeElement).toBe(drink);
  expect(screen.getByRole("button", { name: /Gaseosas y agua/, expanded: true })).toBeTruthy();
  tab("Bebidas asiáticas");
  fireEvent.keyDown(button(/Mover Jugos/), { key: "ArrowUp" });
  click("Guardar menú");
  const expected = structuredClone(DEFAULT_MENU);
  const [soda, lemonade, tea] = expected.beverages;
  [soda.flavors[0], soda.flavors[1]] = [soda.flavors[1], soda.flavors[0]];
  expected.beverages = [lemonade, soda, tea];
  expected.asianBeverages.unshift(...expected.asianBeverages.splice(1, 1));
  await waitFor(() => expect(save.mock.calls[0]?.[0]).toEqual({ content: expected, version: 3 }));
});

it("keeps handles off fixed, single and filtered lists and restores the order on discard", async () => {
  await openMenu({
    ...DEFAULT_MENU,
    planchas: [],
    beverages: DEFAULT_MENU.beverages.slice(0, 1),
  });
  for (const name of ["Buffet", "Planchas", "Bebidas"]) {
    tab(name);
    expect(screen.queryByRole("button", { name: /^Mover / })).toBeNull();
  }
  tab("Ramen");
  fireEvent.keyDown(button("Mover Salsa de soja"), { key: "ArrowUp" });
  click("Mover Miso");
  click("Mover Miso");
  expect(screen.queryByText("Guardar menú")).toBeNull();
  fireEvent.keyDown(button("Mover Miso"), { key: "ArrowUp" });
  search("ramen");
  expect(screen.queryByRole("button", { name: /^Mover / })).toBeNull();
  click("Borrar búsqueda");
  expect(screen.getAllByRole("listitem")[0].textContent).toContain("Miso");
  vi.spyOn(window, "confirm").mockReturnValue(true);
  click("Descartar");
  expect(screen.getAllByRole("listitem")[0].textContent).toContain("Salsa de soja");
  expect(save).not.toHaveBeenCalled();
});

it("searches across tabs, changes only the matching flavor and saves all edits together", async () => {
  await openMenu();
  expect(screen.getAllByRole("tab")).toHaveLength(5);
  expect(screen.queryByRole("button", { name: "Guardar menú" })).toBeNull();
  tab("Planchas");
  search("MENTA");
  expect(screen.getAllByRole("switch")).toHaveLength(2);
  fireEvent.click(screen.getByRole("switch", { name: /Disponible · Con Menta · Limonada/ }));
  click("Borrar búsqueda");
  expect(screen.getByRole("tab", { name: "Planchas", selected: true })).toBeTruthy();
  tab("Bebidas");
  expect(screen.queryByText("Con Menta")).toBeNull();
  expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  expand(/Limonada Jarra/);
  expect(screen.getAllByRole("switch")).toHaveLength(4);
  expect(
    screen.getByRole("switch", { name: "Disponible · Con Menta", checked: false }),
  ).toBeTruthy();
  click("Editar bebida");
  fill("Precio para todos los sabores", "0");
  click("Listo");
  expect(screen.getByRole("dialog")).toBeTruthy();
  fill("Precio para todos los sabores", "13.500");
  click("Listo");
  tab("Ramen");
  expand(/Miso/);
  click("Editar ramen");
  fill("Combo", "30.000");
  click("Listo");
  click("Guardar menú");
  const expected = structuredClone(DEFAULT_MENU);
  expected.beverages[1].flavors[2].outOfStock = true;
  expected.beverages[1].price = 13500;
  expected.ramen[1].combo = 30000;
  await waitFor(() => expect(save.mock.calls[0]?.[0]).toEqual({ content: expected, version: 3 }));
});

it("adds a drink and a flavor to a blank menu, searches the draft, then discards both", async () => {
  await openMenu(EMPTY_MENU);
  tab("Bebidas asiáticas");
  click("Agregar bebida");
  fill("Nombre", "   ");
  fill("Precio para todos los sabores", "7000");
  click("Listo");
  expect(screen.getByRole("dialog")).toBeTruthy();
  fill("Nombre", "Jugos");
  click("Listo");
  click("Agregar sabor");
  fill("Nombre del sabor", "Maracuyá");
  click("Listo");
  search("maracuya jug");
  expect(button(/Editar Maracuyá/)).toBeTruthy();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  click("Descartar");
  expect(screen.getByText(/0 resultados/)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

it("keeps the original version if another editor saves while the day dialog is open", async () => {
  const client = await openMenu();
  click(/Lunes/);
  fill("Precio por kilo", "31000");
  client.setQueryData(["menu"], { content: EMPTY_MENU, version: 4, updatedAt: null });
  await waitFor(() => expect(screen.getAllByText("Cerrado")).toHaveLength(14));
  click("Listo");
  expect(await screen.findByText(/Alguien guardó/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Guardar menú" })).toBeNull();
  click("Descartar mis cambios");
  expect(screen.getAllByText("Cerrado")).toHaveLength(14);
  expect(save).not.toHaveBeenCalled();
});

it("aborts a cancelled photo upload, cleans a late result and keeps the draft untouched", async () => {
  let finish!: (url: string) => void;
  upload.mockReturnValue(
    new Promise<string>((resolve) => {
      finish = resolve;
    }),
  );
  await openMenu();
  search("menta");
  click(/Editar Con Menta ·/);
  fireEvent.click(screen.getByText("Foto y nombre en chino"));
  fireEvent.change(document.querySelector("input[type=file]")!, {
    target: { files: [new File(["photo"], "flavor.jpg", { type: "image/jpeg" })] },
  });
  expect((button("Subiendo foto…") as HTMLButtonElement).disabled).toBe(true);
  click("Cancelar");
  expect(upload.mock.calls[0][1].aborted).toBe(true);
  await act(async () => finish("uploaded"));
  expect(remove).toHaveBeenCalledWith(["uploaded"]);
  expect(screen.queryByRole("button", { name: "Guardar menú" })).toBeNull();
});

it.each(["before", "after"])("keeps edits when reordering a filtered flavor %s its upload finishes", async (timing) => {
  const photo = "https://abc123.public.blob.vercel-storage.com/menu/1b2c.webp";
  let finish!: (url: string) => void;
  upload.mockReturnValue(new Promise<string>((resolve) => { finish = resolve; }));
  await openMenu();
  click(/Lunes/);
  fill("Precio por kilo", "31000");
  click("Listo");
  search("menta jengibre");
  click(/Editar Con Menta y Jengibre/);
  fireEvent.click(screen.getByText("Foto y nombre en chino"));
  fireEvent.change(document.querySelector("input[type=file]")!, {
    target: { files: [new File(["photo"], "flavor.jpg", { type: "image/jpeg" })] },
  });
  if (timing === "after") await act(async () => finish(photo));
  fill("Nombre del sabor", "Con Menta extra y Jengibre");
  fireEvent.click(screen.getByText("Ordenar o quitar"));
  click("Subir");
  click("Subir");
  if (timing === "before") await act(async () => finish(photo));
  expect(screen.getByText("Cambiar foto")).toBeTruthy();
  click("Listo");
  expect(remove).not.toHaveBeenCalled();
  click("Guardar menú");
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const { content } = save.mock.calls[0][0];
  expect(content.buffet.mon.lunch.amount).toBe(31000);
  expect(content.beverages[1].flavors[1]).toEqual({
    ...DEFAULT_MENU.beverages[1].flavors[3],
    name: "Con Menta extra y Jengibre",
    image: photo,
  });
  expect(content.asianBeverages).toEqual(DEFAULT_MENU.asianBeverages);
  await waitFor(() => expect(remove).toHaveBeenCalledWith([photo]));
});

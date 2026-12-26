// @vitest-environment jsdom
import { createElement, type ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_MENU, EMPTY_MENU } from "../convex/lib/menu";
import { Route } from "@/routes/admin._authed._admin.menu";

const save = vi.fn();
const upload = vi.fn();
vi.mock("@tanstack/react-router", () => ({
  useBlocker: vi.fn(),
  useElementScrollRestoration: () => undefined,
  createFileRoute: () => (options: object) => ({ options, useRouteContext: () => ({}) }),
}));
vi.mock("convex/react", () => ({ useConvexAuth: () => ({ isAuthenticated: true }) }));
vi.mock("@convex-dev/react-query", () => ({
  convexQuery: () => ({ queryKey: ["menu"], enabled: false, queryFn: vi.fn() }),
  useConvexMutation: () => save,
}));
vi.mock("@/lib/menu-photo-upload", () => ({
  deleteUnusedPhotos: vi.fn(),
  photoUploadMessage: vi.fn(),
  uploadMenuPhoto: (...args: unknown[]) => upload(...args),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const content = {
  ...EMPTY_MENU,
  buffet: DEFAULT_MENU.buffet,
  ramen: DEFAULT_MENU.ramen.slice(0, 2),
  beverages: [{ ...DEFAULT_MENU.beverages[0], flavors: DEFAULT_MENU.beverages[0].flavors.slice(0, 2) }],
};

function openEditor() {
  const client = new QueryClient();
  client.setQueryData(["menu"], { content, version: 1, updatedAt: 0 });
  const { container } = render(
    createElement(QueryClientProvider, { client }, createElement(Route.options.component as ComponentType)),
  );
  const price = container.querySelector<HTMLInputElement>('input[id$="-mon-lunch-amount"]')!;
  return { client, price };
}

it("keeps edits and the right flavor when an upload completes after a reorder", async () => {
  let finish!: (url: string) => void;
  upload.mockReturnValue(new Promise<string>((resolve) => { finish = resolve; }));
  const { price } = openEditor();
  const move = await screen.findByLabelText("Bajar Coca-Cola Sabor Original");
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [new File(["sample"], "photo.webp")] },
  });
  fireEvent.click(move);
  fireEvent.change(price, { target: { value: "27000" } });
  fireEvent.change(screen.getByDisplayValue("Miso"), { target: { value: "Miso especial" } });
  const url = "https://example.com/photo.webp";
  await act(async () => finish(url));
  fireEvent.click(screen.getByText("Guardar menú"));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  const saved = save.mock.calls[0][0];
  expect(saved.version).toBe(1);
  expect(saved.content.buffet.mon.lunch.amount).toBe(27_000);
  expect(saved.content.ramen[1].name).toBe("Miso especial");
  expect(saved.content.beverages[0].flavors[1]).toMatchObject({
    name: "Coca-Cola Sabor Original", image: url,
  });
});

it("keeps a local draft through a live change and discards to the latest version", async () => {
  const { price, client } = openEditor();
  fireEvent.change(price, { target: { value: "27000" } });
  const updated = structuredClone(content);
  updated.buffet.mon.lunch = { kind: "weight", amount: 28_000 };
  client.setQueryData(["menu"], { content: updated, version: 2, updatedAt: 1 });
  const discard = await screen.findByText("Descartar mis cambios");
  expect(price.value).toBe("27000");
  expect(screen.getByText<HTMLButtonElement>("Guardar menú").disabled).toBe(true);
  fireEvent.click(discard);
  expect(price.value).toBe("28.000");
  expect(save).not.toHaveBeenCalled();
});

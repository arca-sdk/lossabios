import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { newProfile } from "../convex/lib/restaurant";
import { originalYCloud, sendingFor, paymentFor, webhookSecret } from "../convex/lib/restaurantConfig";
import * as restaurantConfig from "../convex/lib/restaurantConfig";

import { DEFAULT_MENU, EMPTY_MENU } from "../convex/lib/menu";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const date = "2026-12-17";
const booking = { name: "Ana", phone: "1128845383", date, time: "12:00", people: 4 };

function setup() {
  const t = convexTest(schema, modules);
  const staff = (id: string, rol = "member") =>
    t.withIdentity({ subject: "user_1", o: { id, rol } });
  return {
    t,
    owner: staff("org_2", "admin"),
    thirdOwner: staff("org_3", "admin"),
    primary: staff("org_1", "admin"),
    second: staff("org_2"),
    other: staff("org_3"),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T14:00:00Z"));
  vi.stubEnv("RESTAURANT_ORG_ID", "org_1");
  vi.stubEnv("INTEGRATIONS_MASTER_KEY", "a1".repeat(32));
  vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("uses the active Clerk membership without a deployment allowlist", async () => {
  const { t, primary, second, other } = setup();
  expect(await t.query(api.access.adminAccess)).toBeNull();
  const signedIn = t.withIdentity({ subject: "user_1" });
  expect(await signedIn.query(api.access.adminAccess)).toBeNull();
  await expect(signedIn.query(api.menu.forStaff)).rejects.toThrow("Sin restaurante activo");
  expect(await primary.query(api.access.adminAccess)).toMatchObject({
    orgId: "org_1",
    role: "admin",
    isPrimary: true,
  });
  expect(await second.query(api.access.adminAccess)).toMatchObject({
    orgId: "org_2",
    role: "member",
    isPrimary: false,
  });
  expect(await other.query(api.access.adminAccess)).toMatchObject({ orgId: "org_3" });
  vi.stubEnv("RESTAURANT_ORG_ID", undefined);
  expect(await primary.query(api.access.adminAccess)).toMatchObject({ isPrimary: false });
});

it("keeps closures, booking limits, repeats and cancellation within a restaurant", async () => {
  const { t, primary, second } = setup();
  await second.mutation(api.bookingClosures.save, {
    from: date,
    to: date,
    services: ["lunch"],
    reason: "private_event",
  });
  expect(await t.query(api.bookingClosures.listUpcoming, { from: date })).toEqual([]);
  await expect(
    second.mutation(api.reservations.add, {
      ...booking,
      sendConfirmation: true,
    }),
  ).rejects.toThrow("WhatsApp");
  for (const time of [booking.time, "13:00", "14:00"]) {
    await second.mutation(api.reservations.add, { ...booking, time, sendConfirmation: false });
  }
  const { reservationId } = await t.mutation(api.reservations.create, booking);
  await t.mutation(api.reservations.create, booking);
  expect((await primary.query(api.reservations.listForDay, { date })).bookings).toMatchObject([
    { _id: reservationId, repeats: [{ name: "Ana" }] },
  ]);
  await expect(
    second.mutation(api.reservations.setStatus, {
      id: reservationId,
      status: "cancelled",
    }),
  ).rejects.toThrow("ya no existe");
  await primary.mutation(api.reservations.setStatus, { id: reservationId, status: "cancelled" });
  const { bookings } = await second.query(api.reservations.listForDay, { date });
  expect(bookings).toHaveLength(3);
  expect(bookings.every((b) => b.status === "confirmed" && !b.repeats.length)).toBe(true);
});

it("allows phone-free staff bookings and checks duplicate numbers within each restaurant", async () => {
  const { primary, second } = setup();
  const staffBooking = { ...booking, sendConfirmation: false };
  await primary.mutation(api.reservations.add, staffBooking);
  const { reservationId } = await second.mutation(api.reservations.add, {
    ...booking,
    phone: "",
    sendConfirmation: true,
  });
  expect((await second.query(api.reservations.listForDay, { date })).bookings).toMatchObject([
    { _id: reservationId, whatsappStatus: "skipped" },
  ]);
  await second.mutation(api.reservations.update, { ...booking, id: reservationId });
  await expect(second.mutation(api.reservations.add, staffBooking)).rejects.toThrow(
    "Este número ya tiene una reserva",
  );
});

it("keeps order retries and numbers local even with the same phone and request ID", async () => {
  const { primary, second } = setup();
  const order = {
    name: booking.name,
    phone: booking.phone,
    requestId: "b".repeat(32),
    lines: [{ combo: "sushi" as const, quantity: 1, vegan: false }],
    pickup: { date, time: "12:00" },
    paid: false,
  };
  for (const [client, token] of [
    [second, "second"],
    [primary, "first"],
    [second, "retry"],
  ] as const) {
    await client.mutation(internal.christmasOrders.insertByStaff, { ...order, token });
  }
  const first = await primary.query(api.christmasOrders.list);
  const other = await second.query(api.christmasOrders.list);
  expect(first.map((o) => o.number)).toEqual([1]);
  expect(other.map((o) => o.number)).toEqual([1]);
  expect(first[0]._id).not.toEqual(other[0]._id);
});

const online = {
  name: booking.name,
  phone: booking.phone,
  pickupTime: "15:00",
  token: "a".repeat(43),
  requestId: "a".repeat(32),
  lines: [{ combo: "sushi" as const, quantity: 1, vegan: false }],
};

it("returns a retry even at the phone limit while refusing new orders with or without an id", async () => {
  const { t, primary } = setup();
  vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "original");
  const first = await t.mutation(internal.christmasOrders.insert, online);
  for (const letter of ["b", "c"]) {
    await t.mutation(internal.christmasOrders.insert, {
      ...online, requestId: letter.repeat(32), token: letter.repeat(43),
    });
  }
  const retry = { ...online, token: "d".repeat(43) };
  await expect(t.mutation(internal.christmasOrders.insert, retry)).resolves.toEqual(first);
  for (const requestId of [undefined, "d".repeat(32)]) {
    await expect(t.mutation(internal.christmasOrders.insert, { ...retry, requestId }))
      .rejects.toThrow("varios pedidos");
  }
  expect(await primary.query(api.christmasOrders.list)).toHaveLength(3);
});

it("loads credentials once per checkout attempt and rechecks payment before reusing its URL", async () => {
  const { t } = setup();
  vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "original");
  const { token, orderId } = await t.mutation(internal.christmasOrders.insert, online);
  const checkoutId = "ORD01EXAMPLE00000000000000001";
  const checkoutUrl = "https://example.com/checkout";
  await t.run((ctx) => ctx.db.patch(orderId, {
    mercadoPago: { checkoutId, checkoutUrl, checkouts: [] },
  }));
  const order = await t.query(internal.christmasOrders.load, { orderId });
  const config = vi.spyOn(restaurantConfig, "paymentFor");
  const response = (status: string) => Response.json({
    id: checkoutId, external_reference: orderId, status, currency: "ARS",
    total_amount: String(order!.total),
    status_detail: status === "processed" ? "accredited" : undefined,
  });
  const provider = vi.fn().mockResolvedValueOnce(response("created")).mockResolvedValueOnce(response("processed"));
  vi.stubGlobal("fetch", provider);
  await expect(t.action(api.christmasOrders.checkout, { token })).resolves.toEqual({ checkoutUrl });
  expect(config).toHaveBeenCalledTimes(1);
  await expect(t.action(api.christmasOrders.checkout, { token })).rejects.toThrow("pago en curso");
  expect(config).toHaveBeenCalledTimes(2);
  expect(provider).toHaveBeenCalledTimes(2);
  expect(await t.query(api.christmasOrders.byToken, { token })).toMatchObject({ paymentStatus: "paid" });
});

it("keeps the public menu and notices separate from additional restaurants", async () => {
  const { t, primary, second } = setup();
  const menu = structuredClone(DEFAULT_MENU);
  const flavor = menu.beverages[0].flavors[0];
  flavor.image = "https://ab12cd34.public.blob.vercel-storage.com/menu/dev/org_1/a.webp";
  await expect(second.mutation(api.menu.save, { version: 0, content: menu })).rejects.toThrow(
    "foto",
  );
  flavor.image = flavor.image.replace("org_1", "org_2");
  await second.mutation(api.menu.save, { version: 0, content: menu });
  expect((await second.query(api.menu.forStaff)).version).toBe(1);
  expect((await primary.query(api.menu.forStaff)).version).toBe(0);
  expect(await t.query(api.menu.get, {})).toEqual(DEFAULT_MENU);
  const id = await second.mutation(api.notices.save, {
    startDate: date,
    endDate: date,
    message: "Solo en el segundo restaurante.",
  });
  expect(await t.query(api.notices.current, { from: date })).toEqual([]);
  expect(await primary.query(api.notices.list, { from: date })).toEqual([]);
  await expect(primary.mutation(api.notices.remove, { id })).rejects.toThrow();
  expect(await second.query(api.notices.list, { from: date })).toHaveLength(1);
});

const closure = {
  from: "2026-12-28",
  to: "2026-12-31",
  reason: "vacation" as const,
  services: ["lunch" as const, "dinner" as const],
};
const announcement = {
  message: "Del lunes 28 al jueves 31 estamos cerrados por vacaciones.",
  startDate: "2026-12-20",
  endDate: closure.to,
};

it("keeps December 28 through January 4 together for staff as the restaurant day advances", async () => {
  const { t, primary, second } = setup();
  const vacation = { ...closure, to: "2027-01-04" };
  await primary.mutation(api.bookingClosures.save, { ...closure, from: "2026-12-27", to: "2026-12-27", reason: "closed" });
  await primary.mutation(api.bookingClosures.save, vacation);
  const dates = [
    "2026-12-28", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04",
  ];
  for (const from of ["2026-12-29", "2026-12-30", "2027-01-01", "2027-01-04"]) {
    const staffDays = await primary.query(api.bookingClosures.list, { from });
    expect(staffDays.map((day) => day.date)).toEqual(dates);
    const publicDays = await t.query(api.bookingClosures.listUpcoming, { from });
    expect(publicDays.map((day) => day.date)).toEqual(dates.filter((date) => date >= from));
    for (const day of publicDays) expect(day.range).toEqual({ from: vacation.from, to: vacation.to });
  }
  expect(await primary.query(api.bookingClosures.list, { from: "2027-01-05" })).toEqual([]);
  expect(await second.query(api.bookingClosures.list, { from: "2026-12-30" })).toEqual([]);
});

it("lists finished closures newest first, with full dates and notes only for that restaurant's staff", async () => {
  const { t, primary, second } = setup();
  const event = {
    from: "2026-12-20", to: "2026-12-20", services: ["dinner" as const],
    reason: "private_event" as const, note: "Cumpleaños",
  };
  await primary.mutation(api.bookingClosures.save, event);
  await primary.mutation(api.bookingClosures.save, closure);
  const before = "2027-05-01";
  await primary.mutation(api.bookingClosures.save, { ...closure, from: before, to: before });
  expect(await primary.query(api.bookingClosures.history, { before })).toMatchObject({
    entries: [closure, event], nextBefore: null,
  });
  expect(await second.query(api.bookingClosures.history, { before })).toEqual({
    entries: [], nextBefore: null,
  });
  await expect(t.query(api.bookingClosures.history, { before })).rejects.toThrow("No autenticado");
});

it("pages back through complete closures even when the first page cuts into a 90-day run", async () => {
  const { second } = setup();
  const earlier = { ...closure, from: "2026-12-16", to: "2026-12-16" };
  const first = { ...closure, from: "2027-01-01", to: "2027-03-31" };
  const last = { ...closure, from: "2027-04-01", to: "2027-06-29" };
  for (const period of [earlier, first, last]) await second.mutation(api.bookingClosures.save, period);
  const history = (before: string) => second.query(api.bookingClosures.history, { before });
  expect(await history("2027-06-30")).toMatchObject({ entries: [last], nextBefore: last.from });
  expect(await history(last.from)).toMatchObject({ entries: [first], nextBefore: first.from });
  expect(await history(first.from)).toMatchObject({ entries: [earlier], nextBefore: null });
});

it("hides a completed vacation as one item and restores the original days, notes and notice links", async () => {
  const { t, primary, second } = setup();
  await primary.mutation(api.bookingClosures.save, { ...closure, note: "Solo equipo" });
  const noticeId = await primary.mutation(api.notices.save, {
    ...announcement, endDate: "2027-01-05", closure,
  });
  const before = "2027-01-01";
  vi.setSystemTime(new Date(before + "T14:00:00Z"));
  const original = await primary.query(api.bookingClosures.list, { from: closure.from });
  expect(original).toHaveLength(3); // Tuesday is implicit.
  const notices = await primary.query(api.notices.list, { from: before });
  const { id, from, to } = (await primary.query(api.bookingClosures.history, { before })).entries[0];
  const selection = { id, from, to };
  await expect(second.mutation(api.bookingClosures.softDelete, selection)).rejects.toThrow();
  await expect(t.mutation(api.bookingClosures.softDelete, selection)).rejects.toThrow("No autenticado");
  await primary.mutation(api.bookingClosures.softDelete, selection);
  expect(await primary.query(api.bookingClosures.history, { before })).toEqual({ entries: [], nextBefore: null });
  expect(await primary.query(api.bookingClosures.recent, { before })).toEqual([]);
  expect(await primary.query(api.bookingClosures.forDay, { date: from })).toBeNull();
  expect(await primary.query(api.bookingClosures.list, { from })).toEqual([]);
  expect(await t.query(api.bookingClosures.listUpcoming, { from })).toEqual([]);
  expect(await primary.query(api.notices.list, { from: before })).toEqual(notices);
  for (const day of original) {
    expect(await t.run((ctx) => ctx.db.get(day._id))).toMatchObject({
      ...day, noticeId, deleted: { groupId: id, by: "user_1", at: Date.now() },
    });
  }

  const trash = { cursor: null };
  const deletedAt = Date.now();
  expect(await primary.query(api.bookingClosures.trash, trash)).toEqual({
    entries: [{ ...closure, id, deletedAt, note: "Solo equipo" }], nextBefore: null,
  });
  expect(await second.query(api.bookingClosures.trash, trash)).toEqual({ entries: [], nextBefore: null });
  await expect(t.query(api.bookingClosures.trash, trash)).rejects.toThrow("No autenticado");
  await expect(second.mutation(api.bookingClosures.restore, { id, deletedAt })).rejects.toThrow("papelera");
  await expect(primary.mutation(api.bookingClosures.restore, { id, deletedAt: deletedAt - 1 })).rejects.toThrow("papelera");
  await primary.mutation(api.bookingClosures.restore, { id, deletedAt });
  expect(await primary.query(api.bookingClosures.list, { from })).toEqual(original);
  expect(await primary.query(api.bookingClosures.trash, trash)).toEqual({ entries: [], nextBefore: null });
  expect(await primary.query(api.notices.list, { from: before })).toEqual(notices);
});

it("rejects partial, stale, ongoing and future deletions, including a continuation across Tuesday", async () => {
  const { primary } = setup();
  await primary.mutation(api.bookingClosures.save, closure);
  const original = await primary.query(api.bookingClosures.list, { from: closure.from });
  const remove = (start: number, end: number) => primary.mutation(api.bookingClosures.softDelete, {
    id: original[start]._id, from: original[start].date, to: original[end].date,
  });
  await expect(remove(0, 2)).rejects.toThrow("ya terminaron");
  vi.setSystemTime(new Date("2026-12-29T14:00:00Z"));
  await expect(remove(0, 0)).rejects.toThrow("cambió");
  await expect(remove(0, 2)).rejects.toThrow("ya terminaron");
  vi.setSystemTime(new Date("2027-01-01T14:00:00Z"));
  await expect(remove(0, 1)).rejects.toThrow("cambió");
  await expect(remove(1, 2)).rejects.toThrow("cambió");
  expect(await primary.query(api.bookingClosures.list, { from: closure.from })).toEqual(original);
  await remove(0, 2);
  await expect(remove(0, 2)).rejects.toThrow("cambió");
});

it("never overwrites a soft-deleted day or a replacement when a closure is backdated", async () => {
  const { primary } = setup();
  const from = closure.from;
  await primary.mutation(api.bookingClosures.save, { ...closure, to: from });
  const first = await primary.query(api.bookingClosures.forDay, { date: from });
  vi.setSystemTime(new Date("2026-12-31T14:00:00Z"));
  const id = first!._id;
  await primary.mutation(api.bookingClosures.softDelete, { id, from, to: from });
  await primary.mutation(api.bookingClosures.save, { ...closure, note: "Nuevo" });
  const replacement = await primary.query(api.bookingClosures.forDay, { date: from });
  expect(replacement?._id).not.toBe(id);
  expect(replacement?.note).toBe("Nuevo");
  const restore = () => primary.mutation(api.bookingClosures.restore, { id, deletedAt: Date.now() });
  await expect(restore()).rejects.toThrow("otro cierre");
  expect(await primary.query(api.bookingClosures.forDay, { date: from })).toEqual(replacement);
  await primary.mutation(api.bookingClosures.remove, { from, to: closure.to });
  await restore();
  expect(await primary.query(api.bookingClosures.forDay, { date: from })).toEqual(first);
});

it("rolls back a restore that would extend an ongoing vacation across a regular Tuesday", async () => {
  const { primary } = setup();
  const from = closure.from;
  await primary.mutation(api.bookingClosures.save, { ...closure, to: from });
  const today = "2026-12-30";
  vi.setSystemTime(new Date(today + "T14:00:00Z"));
  const [day] = (await primary.query(api.bookingClosures.history, { before: today })).entries;
  await primary.mutation(api.bookingClosures.softDelete, { id: day.id, from, to: from });
  await primary.mutation(api.bookingClosures.save, { ...closure, from: today });
  await expect(primary.mutation(api.bookingClosures.restore, { id: day.id, deletedAt: Date.now() }))
    .rejects.toThrow("cierre en curso");
  expect((await primary.query(api.bookingClosures.list, { from: today }))[0].date).toBe(today);
  expect(await primary.query(api.bookingClosures.forDay, { date: from })).toBeNull();
  expect((await primary.query(api.bookingClosures.trash, { cursor: null })).entries[0].id).toBe(day.id);
});

it("rejects a restore that shifts the start of an ongoing closure across a 90-day boundary", async () => {
  const { second } = setup();
  const past = { from: "2027-01-01", to: "2027-01-10" };
  await second.mutation(api.bookingClosures.save, { ...closure, ...past });
  vi.setSystemTime(new Date("2027-01-11T14:00:00Z"));
  const [entry] = (await second.query(api.bookingClosures.history, { before: "2027-01-11" })).entries;
  await second.mutation(api.bookingClosures.softDelete, { id: entry.id, ...past });
  const deletedAt = Date.now();
  await second.mutation(api.bookingClosures.save, { ...closure, from: "2027-01-11", to: "2027-04-10" });
  await second.mutation(api.bookingClosures.save, { ...closure, from: "2027-04-11", to: "2027-04-20" });

  vi.setSystemTime(new Date("2027-04-16T14:00:00Z"));
  const ongoing = () => second.query(api.bookingClosures.list, { from: "2027-04-16" });
  expect((await ongoing())[0].date).toBe("2027-04-11");
  await expect(second.mutation(api.bookingClosures.restore, { id: entry.id, deletedAt }))
    .rejects.toThrow("cierre en curso");
  expect((await ongoing())[0].date).toBe("2027-04-11");
  expect((await second.query(api.bookingClosures.trash, { cursor: null })).entries).toMatchObject([past]);
});

it("pages through separate deleted groups even if they were deleted at the same instant", async () => {
  const { second } = setup();
  for (let day = 1; day <= 21; day++) {
    const date = `2027-01-${String(day).padStart(2, "0")}`;
    await second.mutation(api.bookingClosures.save, { ...closure, from: date, to: date, note: String(day) });
  }
  const days = await second.query(api.bookingClosures.list, { from: "2027-01-01" });
  vi.setSystemTime(new Date("2027-02-01T14:00:00Z"));
  for (const day of days) {
    await second.mutation(api.bookingClosures.softDelete, { id: day._id, from: day.date, to: day.date });
  }
  const first = await second.query(api.bookingClosures.trash, { cursor: null });
  expect(first.nextBefore).toBeTruthy();
  const last = await second.query(api.bookingClosures.trash, { cursor: first.nextBefore });
  expect(last.nextBefore).toBeNull();
  expect([...first.entries, ...last.entries].map((entry) => entry.id)).toEqual(days.reverse().map((day) => day._id));
});

it("shows the full January 11–19 range to guests and keeps adjacent closures separate", async () => {
  const { t, primary } = setup();
  const range = { from: "2027-01-11", to: "2027-01-19" };
  await primary.mutation(api.bookingClosures.save, { ...closure, ...range, note: "Solo equipo" });
  await primary.mutation(api.bookingClosures.save, { ...closure, from: "2027-01-20", to: "2027-01-20" });
  const days = await t.query(api.bookingClosures.listUpcoming, { from: "2027-01-15" });
  expect(days).toEqual([
    ...["2027-01-15", "2027-01-16", "2027-01-17", "2027-01-18", "2027-01-19"].map((date) => ({
      date, range, reason: "vacation", services: closure.services,
    })),
    { date: "2027-01-20", reason: "vacation", services: closure.services },
  ]);
});

it("extends an ongoing linked vacation through Tuesday without changing the published notice or weekly hours", async () => {
  const { t, primary } = setup();
  const original = { ...closure, to: "2027-01-04" };
  const tuesday = "2027-01-05";
  await primary.mutation(api.bookingClosures.save, original);
  const id = await primary.mutation(api.notices.save, {
    ...announcement, endDate: original.to, closure: original,
  });
  vi.setSystemTime(new Date("2026-12-30T15:00:00Z"));
  expect(await primary.mutation(api.bookingClosures.save, {
    ...closure, to: tuesday, replace: { ...original, noticeId: id },
  })).toEqual({ review: [id] });
  for (const from of ["2026-12-30", tuesday]) {
    const rows = await primary.query(api.bookingClosures.list, { from });
    expect(rows[0].date).toBe(original.from);
    expect(rows.at(-1)?.date).toBe(tuesday);
    expect(rows.every((row) => row.noticeId === id)).toBe(true);
  }
  expect(await primary.query(api.bookingClosures.list, { from: "2027-01-06" })).toEqual([]);
  expect(await t.query(api.notices.current, { from: tuesday })).toEqual([]);
  const reserve = () => t.mutation(api.reservations.create, { ...booking, date: tuesday });
  await expect(reserve()).rejects.toThrow("martes");
  await primary.mutation(api.bookingClosures.remove, {
    from: original.from, to: tuesday, notices: { ids: [id], action: "keep" },
  });
  await expect(reserve()).rejects.toThrow("martes");
});

it("preserves the linked vacation when a partial edit ends on an implicit Tuesday", async () => {
  const { t, primary } = setup();
  const vacation = { ...closure, to: "2027-01-05" };
  const note = "Solo equipo";
  await primary.mutation(api.bookingClosures.save, { ...vacation, note });
  const id = await primary.mutation(api.notices.save, { ...announcement, endDate: vacation.to, closure: vacation });
  const to = "2026-12-29";
  vi.setSystemTime(new Date("2026-12-29T15:00:00Z"));
  expect(await primary.mutation(api.bookingClosures.save, { ...closure, to, note })).toEqual({ review: [] });
  const staff = await primary.query(api.bookingClosures.list, { from: closure.from });
  expect(staff.find((day) => day.date === to)).toMatchObject({ noticeId: id, note });
  const days = await t.query(api.bookingClosures.listUpcoming, { from: closure.from });
  expect(days.every((day) => day.range?.from === vacation.from && day.range.to === vacation.to)).toBe(true);
});

it("applies service and note changes to an implicit Tuesday without editing the neighbours", async () => {
  const { primary } = setup();
  await primary.mutation(api.bookingClosures.save, closure);
  const id = await primary.mutation(api.notices.save, { ...announcement, closure });
  const tuesday = "2026-12-29";
  expect(await primary.mutation(api.bookingClosures.save, {
    ...closure, from: tuesday, to: tuesday, services: ["dinner"], note: "Cambio",
  })).toEqual({ review: [id] });
  expect(await primary.query(api.bookingClosures.forDay, { date: tuesday }))
    .toMatchObject({ noticeId: id, note: "Cambio", services: ["dinner"] });
  expect(await primary.query(api.bookingClosures.forDay, { date: closure.from }))
    .toMatchObject({ noticeId: id, services: closure.services });
});

it("does not attach a standalone Tuesday to different closures on either side", async () => {
  const { primary } = setup();
  const monday = { ...closure, to: closure.from };
  await primary.mutation(api.bookingClosures.save, monday);
  await primary.mutation(api.notices.save, { ...announcement, closure: monday });
  await primary.mutation(api.bookingClosures.save, { ...closure, from: "2026-12-30" });
  const tuesday = "2026-12-29";
  expect(await primary.mutation(api.bookingClosures.save, {
    ...closure, from: tuesday, to: tuesday, reason: "closed",
  })).toEqual({ review: [] });
  const day = await primary.query(api.bookingClosures.forDay, { date: tuesday });
  expect(day?.noticeId).toBeUndefined();
  expect(day?.reason).toEqual("closed");
});

it("moves only selected rows when the last date is an implicit Tuesday", async () => {
  const { primary } = setup();
  await primary.mutation(api.bookingClosures.save, closure);
  const id = await primary.mutation(api.notices.save, { ...announcement, closure });
  const replace = { ...closure, to: "2026-12-29", noticeId: id };
  expect(await primary.mutation(api.bookingClosures.save, {
    ...closure, from: "2027-01-01", to: "2027-01-02", replace,
  })).toEqual({ review: [id] });
  const rows = await primary.query(api.bookingClosures.list, { from: closure.from });
  expect(rows.map((row) => row.date)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  expect(rows.every((row) => row.noticeId === id)).toBe(true);
});

it("extends a linked Monday closure through Tuesday without changing its published notice", async () => {
  const { primary, t } = setup();
  const monday = { ...closure, to: closure.from };
  const note = "Solo equipo";
  await primary.mutation(api.bookingClosures.save, { ...monday, note });
  const id = await primary.mutation(api.notices.save, { ...announcement, closure: monday });
  const to = "2026-12-29";
  expect(await primary.mutation(api.bookingClosures.save, { ...closure, to, note })).toEqual({ review: [id] });
  expect(await primary.query(api.bookingClosures.forDay, { date: to })).toMatchObject({ noticeId: id, note });
  expect(await t.query(api.notices.current, { from: closure.from })).toMatchObject([announcement]);
});

it("keeps an explicit Tuesday when extending a range and validates it when publishing", async () => {
  const { primary } = setup();
  const tuesday = { ...closure, from: "2026-12-29", to: "2026-12-29" };
  await primary.mutation(api.bookingClosures.save, tuesday);
  await primary.mutation(api.bookingClosures.save, { ...closure, replace: tuesday });
  const rows = await primary.query(api.bookingClosures.list, { from: tuesday.from });
  expect(rows.map((row) => row.date)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"]);
  await primary.mutation(api.bookingClosures.save, { ...tuesday, reason: "closed" });
  await expect(primary.mutation(api.notices.save, { ...announcement, closure })).rejects.toThrow("cambió");
  await primary.mutation(api.bookingClosures.save, closure);
  const id = await primary.mutation(api.notices.save, { ...announcement, closure });
  expect(await primary.query(api.bookingClosures.forDay, { date: tuesday.from })).toMatchObject({ noticeId: id });
});

it("keeps a completed 90-day group separate from the identical closure that follows it", async () => {
  const { second } = setup();
  const past = { ...closure, from: "2026-10-01", to: "2026-12-29" };
  const current = { ...closure, from: "2026-12-30", to: "2026-12-30" };
  await second.mutation(api.bookingClosures.save, past);
  await second.mutation(api.bookingClosures.save, current);
  const before = await second.query(api.bookingClosures.list, { from: past.from });
  expect(before).toHaveLength(91);
  vi.setSystemTime(new Date("2026-12-30T15:00:00Z"));
  const visible = await second.query(api.bookingClosures.list, { from: current.from });
  expect(visible.map((row) => row.date)).toEqual([current.from]);
  await second.mutation(api.bookingClosures.save, { ...current, note: "Hoy" });
  await second.mutation(api.bookingClosures.remove, { from: current.from, to: current.to });
  expect(await second.query(api.bookingClosures.list, { from: past.from })).toEqual(before.slice(0, 90));
});

it("rejects stale selections that cut into a completed group of identical days", async () => {
  const { second } = setup();
  await second.mutation(api.bookingClosures.save, { ...closure, from: "2026-10-01", to: "2026-12-29" });
  await second.mutation(api.bookingClosures.save, { ...closure, from: "2026-12-30", to: "2026-12-30" });
  vi.setSystemTime(new Date("2026-12-30T15:00:00Z"));
  const stale = { from: "2026-10-02", to: "2026-12-30" };
  await expect(second.mutation(api.bookingClosures.remove, stale)).rejects.toThrow("ya terminó");
  await expect(second.mutation(api.bookingClosures.save, { ...closure, ...stale, reason: "closed" }))
    .rejects.toThrow("ya terminó");
  await expect(second.mutation(api.bookingClosures.save, {
    ...closure, from: stale.to, to: "2026-12-31", replace: { ...closure, ...stale },
  })).rejects.toThrow("ya terminó");
  await expect(second.mutation(api.notices.save, {
    ...announcement, closure: { ...closure, ...stale },
  })).rejects.toThrow("ya terminó");
});

it("anchors ongoing closures at the same boundary across multiple 90-day groups and Tuesdays", async () => {
  const { primary } = setup();
  for (const [from, to] of [
    ["2027-01-01", "2027-03-31"], ["2027-04-01", "2027-06-29"], ["2027-06-30", "2027-07-05"],
  ]) {
    await primary.mutation(api.bookingClosures.save, { ...closure, from, to });
  }
  const tuesday = await primary.query(api.bookingClosures.list, { from: "2027-06-29" });
  expect(tuesday[0].date).toBe("2027-04-01");
  for (const from of ["2027-06-30", "2027-07-05"]) {
    const days = await primary.query(api.bookingClosures.list, { from });
    expect(days[0].date).toBe("2027-06-30");
    expect(days.at(-1)?.date).toBe("2027-07-05");
  }
});

it("protects finished closures from backdated selections and rejects wholly elapsed ranges", async () => {
  const { primary } = setup();
  const past = { from: "2026-12-27", to: "2026-12-27" };
  await primary.mutation(api.bookingClosures.save, { ...closure, ...past, reason: "private_event" });
  vi.setSystemTime(new Date("2026-12-30T15:00:00Z"));
  const overlapping = { ...closure, from: past.from };
  await expect(primary.mutation(api.bookingClosures.save, overlapping)).rejects.toThrow("ya terminó");
  await expect(primary.mutation(api.bookingClosures.save, { ...closure, to: "2026-12-28" }))
    .rejects.toThrow("hoy");
  await primary.mutation(api.bookingClosures.save, closure);
  await expect(primary.mutation(api.bookingClosures.save, { ...overlapping, replace: closure }))
    .rejects.toThrow("otro cierre");
  await expect(primary.mutation(api.bookingClosures.remove, { from: past.from, to: closure.to }))
    .rejects.toThrow("ya terminó");
  expect(await primary.query(api.bookingClosures.forDay, { date: past.from })).toMatchObject({ reason: "private_event" });
  await primary.mutation(api.bookingClosures.remove, { from: closure.from, to: closure.to });
  expect(await primary.query(api.bookingClosures.forDay, { date: closure.from })).toBeNull();
});

it("completes a vacation that only has its first day saved, even when that day is already past", async () => {
  const { t, primary, second } = setup();
  const vacation = { ...closure, to: "2027-01-05" };
  await primary.mutation(api.bookingClosures.save, { ...closure, to: closure.from });
  const first = await primary.query(api.bookingClosures.forDay, { date: closure.from });
  const popup = {
    message: "Del 28 de diciembre al 5 de enero estamos cerrados por vacaciones.",
    startDate: vacation.from, endDate: vacation.to, display: "popup" as const,
  };
  const id = await primary.mutation(api.notices.save, popup);
  vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
  const from = "2026-12-31";
  expect(await primary.query(api.bookingClosures.list, { from })).toEqual([]);
  expect(await primary.query(api.bookingClosures.recent, { before: from })).toEqual([first]);
  expect(await second.query(api.bookingClosures.recent, { before: from })).toEqual([]);
  await expect(t.query(api.bookingClosures.recent, { before: from })).rejects.toThrow("No autenticado");
  expect(await t.query(api.notices.current, { from })).toEqual([{ ...popup, _id: id }]);
  expect(await t.query(api.bookingClosures.listUpcoming, { from })).toEqual([]);
  expect(await primary.mutation(api.bookingClosures.save, vacation)).toEqual({ review: [] });
  const days = await primary.query(api.bookingClosures.list, { from });
  expect(days.every((day) => !day.noticeId)).toBe(true);
  expect(days[0]).toEqual(first);
  expect(days.map((day) => day.date)).toEqual([
    "2026-12-28", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05",
  ]);
  const publicDays = await t.query(api.bookingClosures.listUpcoming, { from });
  expect(publicDays.find((day) => day.date === "2027-01-04")).toEqual({
    date: "2027-01-04", reason: "vacation", services: closure.services,
    range: { from: vacation.from, to: vacation.to },
  });
  for (const time of ["12:00", "20:00"]) {
    await expect(t.mutation(api.reservations.create, { ...booking, date: "2027-01-04", time }))
      .rejects.toThrow("vacaciones");
  }
  await expect(t.mutation(api.reservations.create, { ...booking, date: "2027-01-06" }))
    .resolves.toHaveProperty("reservationId");
});

it("protects the whole earlier closure and its details when extending a vacation", async () => {
  const { primary } = setup();
  const first = { ...closure, from: "2026-12-27", to: closure.from };
  await primary.mutation(api.bookingClosures.save, first);
  vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
  const rest = { ...closure, from: "2026-12-31", to: "2027-01-05" };
  await primary.mutation(api.bookingClosures.save, rest);
  const id = await primary.mutation(api.notices.save, { ...announcement, endDate: rest.to, closure: rest });
  const replace = { ...rest, noticeId: id };
  const full = { ...rest, from: first.from };
  for (const edit of [
    { ...full, from: closure.from }, { ...full, note: "Otro evento" },
    { ...full, services: ["dinner" as const] }, { ...full, reason: "private_event" as const },
  ]) {
    await expect(primary.mutation(api.bookingClosures.save, edit)).rejects.toThrow("ya terminó");
    await expect(primary.mutation(api.bookingClosures.save, { ...edit, replace })).rejects.toThrow("otro cierre");
  }
  await expect(primary.mutation(api.bookingClosures.save, { ...full, replace, to: "2027-01-04" }))
    .rejects.toThrow("otro cierre");
  expect(await primary.query(api.bookingClosures.forDay, { date: "2026-12-30" })).toBeNull();
  expect((await primary.query(api.bookingClosures.list, { from: rest.from }))[0].date).toBe(rest.from);
  expect((await primary.query(api.notices.list, { from: rest.from }))[0].closureRevision).toBeUndefined();
});

it("leaves two independently linked vacations intact even when their services and reasons match", async () => {
  const { primary } = setup();
  const first = { ...closure, to: closure.from };
  const rest = { ...closure, from: "2026-12-31", to: "2027-01-05" };
  for (const period of [first, rest]) {
    await primary.mutation(api.bookingClosures.save, period);
    await primary.mutation(api.notices.save, { ...announcement, endDate: rest.to, closure: period });
  }
  vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
  const rows = await primary.query(api.bookingClosures.list, { from: first.from });
  const full = { ...rest, from: first.from };
  await expect(primary.mutation(api.bookingClosures.save, full)).rejects.toThrow("ya terminó");
  await expect(primary.mutation(api.bookingClosures.save, {
    ...full, replace: { ...rest, noticeId: rows[1].noticeId },
  })).rejects.toThrow("otro cierre");
  expect(await primary.query(api.bookingClosures.list, { from: first.from })).toEqual(rows);
});

it("does not adopt a future event's notice just because a new range includes its date", async () => {
  const { primary } = setup();
  const future = { ...closure, from: "2027-01-03", to: "2027-01-03" };
  await primary.mutation(api.bookingClosures.save, future);
  const id = await primary.mutation(api.notices.save, { ...announcement, endDate: future.to, closure: future });
  vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
  const saved = await primary.mutation(api.bookingClosures.save, { ...closure, to: "2027-01-05" });
  expect(saved.review).toEqual([]);
  const days = await primary.query(api.bookingClosures.list, { from: closure.from });
  expect(days.filter((day) => day.noticeId === id).map((day) => day.date)).toEqual([future.from]);
});

it("recognizes the ongoing link when the extension ends today on an implicit Tuesday", async () => {
  const { primary } = setup();
  const first = "2026-12-26";
  await primary.mutation(api.bookingClosures.save, { ...closure, from: first, to: first });
  await primary.mutation(api.bookingClosures.save, closure);
  const id = await primary.mutation(api.notices.save, { ...announcement, closure });
  vi.setSystemTime(new Date("2026-12-29T15:00:00Z"));
  const today = "2026-12-29";
  expect(await primary.query(api.bookingClosures.forDay, { date: today })).toBeNull();
  expect(await primary.mutation(api.bookingClosures.save, { ...closure, from: first, to: today }))
    .toEqual({ review: [id] });
  const days = await primary.query(api.bookingClosures.list, { from: today });
  expect(days[0].date).toBe(first);
  expect(days.at(-1)?.date).toBe(closure.to);
  expect(days.every((day) => day.noticeId === id)).toBe(true);
});

it.each(["calendar", "change dates"])("joins the saved vacation start to its linked remainder via %s", async (method) => {
  const { t, primary } = setup();
  await primary.mutation(api.bookingClosures.save, { ...closure, to: closure.from });
  vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
  const rest = { ...closure, from: "2026-12-31", to: "2027-01-05" };
  await primary.mutation(api.bookingClosures.save, rest);
  const popup = { message: "Del 31 al 5 estamos cerrados.", startDate: rest.from, endDate: rest.to, display: "popup" as const };
  const id = await primary.mutation(api.notices.save, { ...popup, closure: rest });
  const from = rest.from;
  expect((await primary.query(api.bookingClosures.list, { from }))[0].date).toBe(rest.from);
  const edit = method === "calendar" ? closure : {
    ...closure, to: rest.to, replace: { ...rest, noticeId: id },
  };
  expect(await primary.mutation(api.bookingClosures.save, edit)).toEqual({ review: [id] });
  const days = await primary.query(api.bookingClosures.list, { from });
  expect(days.map((day) => day.date)).toEqual([
    "2026-12-28", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05",
  ]);
  expect(days.every((day) => day.noticeId === id)).toBe(true);
  expect(await primary.query(api.notices.list, { from })).toMatchObject([{ _id: id, closureRevision: 1 }]);
  expect(await t.query(api.notices.current, { from })).toEqual([{ ...popup, _id: id }]);
});

it("corrects an ongoing vacation's start without changing the linked public notice", async () => {
  const { t, primary } = setup();
  vi.setSystemTime(new Date("2026-12-30T15:00:00Z"));
  const from = "2026-12-30";
  const original = { ...closure, from, to: "2027-01-04" };
  await primary.mutation(api.bookingClosures.save, original);
  const message = "Volvemos en enero.";
  const id = await primary.mutation(api.notices.save, {
    startDate: from, endDate: original.to, message, closure: original,
  });
  const actual = { ...original, from: "2026-12-28" };
  expect(await primary.mutation(api.bookingClosures.save, {
    ...actual, replace: { ...original, noticeId: id },
  })).toEqual({ review: [id] });
  const days = await primary.query(api.bookingClosures.list, { from });
  expect(days[0]).toMatchObject({ date: actual.from, noticeId: id });
  expect(days.at(-1)?.date).toBe(actual.to);
  expect(days.every((day) => day.noticeId === id)).toBe(true);
  expect(await t.query(api.notices.current, { from })).toMatchObject([{ message, startDate: from }]);
  expect((await primary.query(api.notices.list, { from }))[0].closureChangedAt).toBeDefined();
  await primary.mutation(api.bookingClosures.save, {
    ...actual, to: "2027-01-03", replace: { ...actual, noticeId: id },
  });
  const updated = await primary.query(api.bookingClosures.list, { from: "2027-01-01" });
  expect(updated[0].date).toBe(actual.from);
  expect(updated.at(-1)?.date).toBe("2027-01-03");
});

it("links only matching saved days and keeps announcement details out of booking data", async () => {
  const { t, primary, second } = setup();
  await primary.mutation(api.bookingClosures.save, { ...closure, note: "Interno" });
  const publish = () => primary.mutation(api.notices.save, { ...announcement, closure });
  await expect(second.mutation(api.notices.save, { ...announcement, closure })).rejects.toThrow("cambió");
  await expect(primary.mutation(api.notices.save, {
    ...announcement, closure: { ...closure, reason: "closed" },
  })).rejects.toThrow("cambió");
  expect(await primary.query(api.notices.list, { from: date })).toEqual([]);
  const id = await publish();
  await expect(publish()).rejects.toThrow("ya tiene un aviso");
  expect(await primary.query(api.notices.list, { from: date })).toHaveLength(1);
  const staff = await primary.query(api.bookingClosures.list, { from: date });
  expect(staff.map((day) => day.noticeId)).toEqual([id, id, id]);
  expect(await t.query(api.bookingClosures.listUpcoming, { from: date })).toEqual(
    ["2026-12-28", "2026-12-30", "2026-12-31"].map((date) => ({
      date, reason: closure.reason, services: closure.services, range: { from: closure.from, to: closure.to },
    })),
  );
  expect(await t.query(api.notices.current, { from: closure.from })).toEqual([
    { ...announcement, _id: id, display: "banner" },
  ]);
  await primary.mutation(api.notices.remove, { id });
  const remaining = await primary.query(api.bookingClosures.list, { from: date });
  expect(remaining).toHaveLength(3);
  expect(remaining.every((day) => !day.noticeId && day.note === "Interno")).toBe(true);
});

it("moves a linked range atomically and waits for staff review before changing the message", async () => {
  const { t, primary } = setup();
  await primary.mutation(api.bookingClosures.save, closure);
  const id = await primary.mutation(api.notices.save, { ...announcement, closure });
  expect(await primary.mutation(api.bookingClosures.save, { ...closure, note: "Privado" }))
    .toEqual({ review: [] });
  const replace = { ...closure, note: "Privado", noticeId: id };
  await primary.mutation(api.bookingClosures.save, { ...closure, from: "2027-01-04", to: "2027-01-04" });
  await expect(primary.mutation(api.bookingClosures.save, {
    ...closure, replace, from: "2027-01-01", to: "2027-01-04",
  })).rejects.toThrow("otro cierre");
  await expect(primary.mutation(api.bookingClosures.save, {
    ...closure, replace: { ...replace, reason: "closed" }, to: "2027-01-03",
  })).rejects.toThrow("cambió");
  const move = { ...closure, replace, from: "2026-12-31", to: "2027-01-02" };
  expect(await primary.mutation(api.bookingClosures.save, move)).toEqual({ review: [id] });
  const staff = await primary.query(api.bookingClosures.list, { from: date });
  expect(staff.map((d) => [d.date, d.noticeId])).toEqual([
    ["2026-12-31", id], ["2027-01-01", id], ["2027-01-02", id], ["2027-01-04", undefined],
  ]);
  expect(await t.query(api.notices.current, { from: "2026-12-31" })).toEqual([
    { ...announcement, _id: id, display: "banner" },
  ]);
  const [pending] = await primary.query(api.notices.list, { from: date });
  expect(pending.closureChangedAt).toBeDefined();
  await expect(primary.mutation(api.notices.save, { id, ...announcement })).rejects.toThrow("cambió");
  const review = {
    id, ...announcement, reviewedChange: pending.closureChangedAt, closureRevision: pending.closureRevision,
  };
  await primary.mutation(api.notices.save, { ...review, endDate: move.to, message: "Fechas nuevas" });
  const [reviewed] = await primary.query(api.notices.list, { from: date });
  expect(reviewed.closureChangedAt).toBeUndefined();
  expect(reviewed.closureRevision).toBe(pending.closureRevision);
  // Both a draft from before the move and a second concurrent review are stale.
  await expect(primary.mutation(api.notices.save, { id, ...announcement })).rejects.toThrow("cambió");
  await expect(primary.mutation(api.notices.save, review)).rejects.toThrow("cambió");
  expect(await t.query(api.notices.current, { from: move.to })).toMatchObject([{ message: "Fechas nuevas" }]);
  await primary.mutation(api.notices.save, {
    id, ...announcement, version: reviewed.version, closureRevision: reviewed.closureRevision,
    endDate: move.to, message: "Actualizado",
  });
  expect(await t.query(api.notices.current, { from: move.to })).toMatchObject([{ message: "Actualizado" }]);
});

it("protects a notice already awaiting review before closure revisions existed", async () => {
  const { t, primary } = setup();
  const id = await primary.mutation(api.notices.save, announcement);
  await t.run((ctx) => ctx.db.patch(id, { closureChangedAt: 100 }));
  await primary.mutation(api.notices.save, { id, ...announcement, reviewedChange: 100, message: "Revisado" });
  await expect(primary.mutation(api.notices.save, { id, ...announcement })).rejects.toThrow("cambió");
});

it("invalidates an open review when another day is removed even within the same millisecond", async () => {
  const { primary } = setup();
  await primary.mutation(api.bookingClosures.save, closure);
  const id = await primary.mutation(api.notices.save, { ...announcement, closure });
  await primary.mutation(api.bookingClosures.save, { ...closure, reason: "closed" });
  const [first] = await primary.query(api.notices.list, { from: date });
  await primary.mutation(api.bookingClosures.remove, {
    from: closure.to, to: closure.to, notices: { ids: [id], action: "keep" },
  });
  await expect(primary.mutation(api.notices.save, {
    id, ...announcement, reviewedChange: first.closureChangedAt, closureRevision: first.closureRevision,
  })).rejects.toMatchObject({ data: { kind: "conflict", message: expect.stringContaining("El cierre cambió") } });
});

it("requires the exact removal decision and keeps other days closed on a partial removal", async () => {
  const { primary, second } = setup();
  await primary.mutation(api.bookingClosures.save, closure);
  const id = await primary.mutation(api.notices.save, { ...announcement, closure });
  const unrelated = await primary.mutation(api.notices.save, { ...announcement, message: "Otra cosa" });
  const one = { from: closure.to, to: closure.to };
  await expect(primary.mutation(api.bookingClosures.remove, one)).rejects.toThrow("cambiaron");
  await expect(primary.mutation(api.bookingClosures.remove, {
    ...one, notices: { ids: [unrelated], action: "remove" },
  })).rejects.toThrow("cambiaron");
  await expect(second.mutation(api.bookingClosures.remove, {
    ...one, notices: { ids: [id], action: "remove" },
  })).rejects.toThrow("cambiaron");
  expect(await primary.query(api.bookingClosures.list, { from: date })).toHaveLength(3);
  await primary.mutation(api.bookingClosures.remove, {
    ...one, notices: { ids: [id], action: "keep" },
  });
  const saved = await primary.query(api.notices.list, { from: date });
  expect(saved.find((notice) => notice._id === id)?.closureChangedAt).toBeDefined();
  await primary.mutation(api.bookingClosures.remove, {
    from: closure.from, to: closure.from, notices: { ids: [id], action: "remove" },
  });
  const remaining = await primary.query(api.bookingClosures.list, { from: date });
  expect(remaining).toHaveLength(1);
  expect(remaining[0].date).toBe("2026-12-30");
  expect(remaining[0].noticeId).toBeUndefined();
  expect(await primary.query(api.notices.list, { from: date })).toMatchObject([{ _id: unrelated }]);
});

it("rejects stale notice edits without a closure, including two saves in the same millisecond", async () => {
  const { t, primary } = setup();
  const colleague = t.withIdentity({ subject: "user_2", o: { id: "org_1", rol: "member" } });
  const id = await primary.mutation(api.notices.save, announcement);
  const read = async () => (await primary.query(api.notices.list, { from: date }))[0];
  // An existing notice with no version is safe to edit once, even from an older client.
  await colleague.mutation(api.notices.save, { id, ...announcement, message: "Nuevo horario" });
  await expect(primary.mutation(api.notices.save, { id, ...announcement })).rejects.toThrow("El aviso cambió");
  const saved = await read();
  expect(saved.message).toBe("Nuevo horario");
  const edit = { id, ...announcement, version: saved.version };
  await primary.mutation(api.notices.save, { ...edit, message: "Horario confirmado" });
  await expect(colleague.mutation(api.notices.save, edit)).rejects.toThrow("El aviso cambió");
  expect(saved.version).toBe(1);
  expect((await read()).version).toBe(2);
  expect(await t.query(api.notices.current, { from: closure.from })).toEqual([
    { _id: id, ...announcement, display: "banner", message: "Horario confirmado" },
  ]);
});

it("stores, edits and explicitly removes a restaurant's optional notice indicator", async () => {
  const { t, primary, second } = setup();
  const notice = { message: "Cerrados por vacaciones.", startDate: date, endDate: "2027-01-05" };
  const indicator = {
    label: "Vacaciones",
    color: "red" as const,
    startDate: "2026-12-28",
    endDate: notice.endDate,
  };
  const id = await primary.mutation(api.notices.save, {
    ...notice, indicator: { ...indicator, label: "  Vacaciones " },
  });
  const current = () => t.query(api.notices.current, { from: indicator.startDate });
  expect(await current()).toEqual([{ _id: id, ...notice, display: "banner", indicator }]);
  await expect(second.mutation(api.notices.save, { ...notice, id, indicator: null })).rejects.toThrow();
  await expect(primary.mutation(api.notices.save, {
    ...notice, id, indicator: { ...indicator, startDate: "2026-12-01" },
  })).rejects.toThrow(/fechas del aviso/);
  await primary.mutation(api.notices.save, { ...notice, id, display: "popup" });
  expect(await current()).toMatchObject([{ display: "popup", indicator }]);
  await primary.mutation(api.notices.save, { ...notice, id, version: 1, indicator: null });
  expect(await current()).toEqual([{ _id: id, ...notice, display: "popup" }]);
  expect((await primary.query(api.notices.list, { from: date }))[0].indicator).toBeUndefined();
});

it("upgrades an existing notice to a popup for its inclusive dates, independently of booking closures", async () => {
  const { t, primary, second } = setup();
  const notice = {
    message: "Del lunes 28 de diciembre al martes 5 de enero estamos cerrados por vacaciones",
    shortMessage: "Cerrado por vacaciones",
    startDate: "2026-12-28",
    endDate: "2027-01-05",
  };
  const id = await primary.mutation(api.notices.save, notice);
  const current = (from: string) => t.query(api.notices.current, { from });
  expect(await current(notice.startDate)).toEqual([{ _id: id, ...notice, display: "banner" }]);
  await expect(second.mutation(api.notices.save, { id, ...notice, display: "popup" })).rejects.toThrow("ya no existe");
  await primary.mutation(api.notices.save, { id, ...notice, display: "popup" });
  expect(await current("2026-12-27")).toEqual([]);
  expect(await current(notice.startDate)).toEqual([{ _id: id, ...notice, display: "popup" }]);
  expect(await current(notice.endDate)).toEqual([{ _id: id, ...notice, display: "popup" }]);
  expect(await current("2027-01-06")).toEqual([]);
  expect(await t.query(api.bookingClosures.listUpcoming, { from: notice.startDate })).toEqual([]);

  // Omitting the display leaves it intact.
  await primary.mutation(api.notices.save, { id, ...notice, version: 1 });
  expect(await primary.query(api.notices.list, { from: notice.startDate })).toMatchObject([{ display: "popup" }]);
  await primary.mutation(api.notices.save, { id, ...notice, version: 2, display: "banner" });
  expect(await current(notice.startDate)).toEqual([{ _id: id, ...notice, display: "banner" }]);
});

const profile = {
  ...newProfile("Norte"),
  address: "Calle 123",
  whatsapp: "5491123456789",
  published: true,
};
const saveSite = { profile, expectedOrgId: "org_2" };
const slug = profile.slug;

it("renders only the requested public content for one published address", async () => {
  const { t, owner } = setup();
  const domain = "norte.example";
  await owner.mutation(api.restaurants.save, saveSite);
  await t.mutation(internal.restaurants.setDomain, { slug, domain });
  const content = { ...EMPTY_MENU, planchas: DEFAULT_MENU.planchas };
  await owner.mutation(api.menu.save, { content, version: 0 });
  await owner.mutation(api.bookingClosures.save, {
    from: date, to: date, services: ["lunch"], reason: "private_event", note: "Staff only",
  });
  const site = await t.query(api.restaurants.get, { slug });
  for (const address of [{ slug }, { domain }]) {
    const args = { ...address, from: date };
    const menu = { kind: "menu", profile: site, menu: content };
    expect(await t.query(api.restaurants.page, args)).toEqual(menu);
    expect(await t.query(api.restaurants.page, { ...args, vista: "navidad" })).toEqual(menu);
    expect(await t.query(api.restaurants.page, { ...args, vista: "reserva" })).toEqual({
      kind: "reserva", profile: site, closures: [{ date, services: ["lunch"], reason: "private_event" }],
    });
  }
  for (const address of [{}, { slug, domain }, { domain: "unknown.example" }, { slug: "other" }]) {
    expect(await t.query(api.restaurants.page, { ...address, from: date })).toBeNull();
  }
  await owner.mutation(api.restaurants.save, {
    ...saveSite, profile: { ...profile, published: false },
  });
  expect(await t.query(api.restaurants.page, { domain, from: date })).toBeNull();
  expect(await t.query(api.restaurants.page, { slug, vista: "reserva", from: date })).toBeNull();
});

it("only allows the active owner to publish and keeps each URL permanently assigned", async () => {
  const { t, primary, second, owner, thirdOwner } = setup();
  await expect(
    primary.mutation(api.restaurants.save, { ...saveSite, expectedOrgId: "org_1" }),
  ).rejects.toThrow();
  await expect(second.mutation(api.restaurants.save, saveSite)).rejects.toThrow("administrador");
  await expect(
    owner.mutation(api.restaurants.save, { ...saveSite, expectedOrgId: "org_3" }),
  ).rejects.toThrow();
  await owner.mutation(api.restaurants.save, {
    ...saveSite,
    profile: { ...profile, published: false },
  });
  expect(await t.query(api.restaurants.get, { slug })).toBeNull();
  expect((await second.query(api.menu.forStaff)).content).toEqual(EMPTY_MENU);
  await expect(t.mutation(api.reservations.create, { ...booking, slug })).rejects.toThrow(
    "disponible",
  );
  await expect(
    t.mutation(api.reservations.create, { ...booking, slug: "unknown" }),
  ).rejects.toThrow("disponible");
  await expect(
    thirdOwner.mutation(api.restaurants.save, { ...saveSite, expectedOrgId: "org_3" }),
  ).rejects.toThrow("Otro restaurante");
  await expect(
    owner.mutation(api.restaurants.save, { ...saveSite, profile: { ...profile, slug: "norte2" } }),
  ).rejects.toThrow("reservado");
  await owner.mutation(api.restaurants.save, saveSite);
  expect(await t.query(api.restaurants.get, { slug })).toEqual({
    ...profile,
    domain: null,
    payments: false,
  });
  expect(await t.query(api.menu.get, { slug })).toEqual(EMPTY_MENU);
  const content = { ...EMPTY_MENU, planchas: DEFAULT_MENU.planchas };
  await second.mutation(api.menu.save, { content, version: 0 });
  await second.mutation(api.notices.save, { startDate: date, endDate: date, message: "Norte" });
  expect(await t.query(api.menu.get, { slug })).toEqual(content);
  expect(await t.query(api.notices.current, { slug, from: date })).toMatchObject([
    { message: "Norte" },
  ]);
  expect(await t.query(api.menu.get, {})).toEqual(DEFAULT_MENU);
  expect(await t.query(api.notices.current, { from: date })).toEqual([]);
  await owner.mutation(api.restaurants.save, {
    ...saveSite,
    profile: { ...profile, published: false },
  });
  expect(await t.query(api.menu.get, { slug })).toEqual(EMPTY_MENU);
  expect(await t.query(api.notices.current, { slug, from: date })).toEqual([]);
});

it("enforces each weekly schedule and closure, including Tuesdays, without changing Los Sabios", async () => {
  const { t, owner, primary } = setup();
  const p = structuredClone(profile);
  const tue = "2026-12-22";
  p.hours[2] = { lunch: { start: "12:15", end: "13:00" }, dinner: { start: "", end: "" } };
  await owner.mutation(api.restaurants.save, { ...saveSite, profile: p });
  const input = { ...booking, date: tue, time: "12:15" };
  await expect(t.mutation(api.reservations.create, { ...input, time: "12:00" })).rejects.toThrow();
  await expect(
    t.mutation(api.reservations.create, { ...input, slug, time: "13:00" }),
  ).rejects.toThrow("horario");
  const { reservationId } = await t.mutation(api.reservations.create, { ...input, slug });
  expect(await t.query(api.reservations.confirmation, { reservationId })).toBeNull();
  expect(await t.query(api.reservations.confirmation, { reservationId, slug })).toEqual({
    whatsappStatus: "not_configured",
  });
  expect((await primary.query(api.reservations.listForDay, { date: tue })).bookings).toEqual([]);
  await owner.mutation(api.bookingClosures.save, {
    from: tue,
    to: tue,
    services: ["lunch"],
    reason: "private_event",
  });
  expect(await t.query(api.bookingClosures.listUpcoming, { from: tue, slug })).toHaveLength(1);
  await expect(
    t.mutation(api.reservations.create, { ...input, time: "12:45", slug }),
  ).rejects.toThrow("horario");
  const token = "c".repeat(43);
  await t.run((ctx) => ctx.db.patch(reservationId, { cancelToken: token }));
  await owner.mutation(api.restaurants.save, { ...saveSite, profile: { ...p, published: false } });
  expect(await t.query(api.reservations.cancelLink, { token })).toMatchObject({
    restaurant: { name: profile.name, whatsapp: profile.whatsapp },
  });
  await t.mutation(api.reservations.cancelWithLink, { token });
  expect(await t.query(api.reservations.cancelLink, { token })).toMatchObject({
    state: "cancelled",
  });
});

const payment = { token: "private-token", secret: "private-signing", descriptor: "NORTE" };
const whatsapp = {
  key: "private-key",
  secret: "private-y-signing",
  enabled: true,
  from: "+5491111111111",
  language: "es_AR",
  booking: "booking",
  bookingNotes: "notes",
  order: "",
  orderNotes: "",
};
const savePayment = { expectedOrgId: "org_2", version: 0, input: { payment } };
const saveWhatsApp = { expectedOrgId: "org_2", version: 0, input: { whatsapp } };

it("keeps primary payment credentials and checks the restaurant on payment updates", async () => {
  const { t, owner, primary } = setup();
  vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "original");
  vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", "original-signing");
  expect((await t.run((ctx) => paymentFor(ctx, "org_1")))?.accessToken).toBe("original");
  expect(await t.run((ctx) => paymentFor(ctx, "org_2"))).toBeNull();
  const input = {
    name: booking.name,
    phone: booking.phone,
    pickupTime: "15:00",
    token: "a".repeat(43),
    lines: [{ combo: "sushi" as const, quantity: 1, vegan: false }],
  };
  const original = await t.mutation(internal.christmasOrders.insert, input);
  await owner.mutation(api.restaurants.save, saveSite);
  const order = { ...input, slug, token: "b".repeat(43) };

  await owner.mutation(api.restaurants.save, {
    ...saveSite,
    profile: { ...profile, christmas: true },
  });
  await expect(t.mutation(internal.christmasOrders.insert, order)).rejects.toThrow();
  await owner.action(api.integrations.save, savePayment);
  expect((await t.run((ctx) => paymentFor(ctx, "org_2")))?.accessToken).toBe(payment.token);
  expect(await t.query(api.restaurants.get, { slug })).toEqual({
    ...profile,
    christmas: true,
    domain: null,
    payments: true,
  });
  expect(await t.query(api.restaurants.page, { slug, vista: "navidad", from: date })).toEqual({
    kind: "navidad", profile: { ...profile, christmas: true, domain: null, payments: true },
  });
  const saved = await t.mutation(internal.christmasOrders.insert, order);
  const domain = "norte.example";
  await t.mutation(internal.restaurants.setDomain, { slug, domain });
  const [row] = await owner.query(api.christmasOrders.list);
  expect(row.paymentUrl).toBe("https://norte.example/navidad/pedido/" + saved.token);
  expect(await t.query(internal.christmasOrders.load, { orderId: saved.orderId })).toMatchObject({
    siteUrl: "https://norte.example",
  });
  expect(await t.query(api.christmasOrders.byToken, { token: saved.token, domain })).toMatchObject({
    restaurant: { domain },
  });
  expect(await t.query(api.christmasOrders.byToken, { token: original.token, domain })).toBeNull();
  expect((await primary.query(api.christmasOrders.list))[0].paymentUrl).toBe(
    "https://lossabios.com.ar/navidad/pedido/" + original.token,
  );
  const event = {
    externalReference: saved.orderId,
    checkout: {
      id: "ORDER1",
      status: "processed",
      statusDetail: "accredited",
      amount: row.total,
      currency: "ARS",
      lastUpdated: Date.now(),
    },
  };
  expect(
    await t.mutation(internal.christmasOrders.applyCheckout, { ...event, orgId: "org_1" }),
  ).toBe(false);
  expect(
    await t.mutation(internal.christmasOrders.applyCheckout, { ...event, orgId: "org_2" }),
  ).toBe(true);
  expect(await t.query(api.christmasOrders.byToken, { token: original.token })).toMatchObject({
    restaurant: null,
    paymentStatus: "unpaid",
  });
  expect(await t.query(api.christmasOrders.byToken, { token: saved.token })).toMatchObject({
    restaurant: { slug, address: profile.address },
    paymentStatus: "paid",
  });
  expect(await primary.query(api.christmasOrders.list)).toHaveLength(1);
});

it("keeps YCloud delivery and setup on the deployment endpoint across migration", async () => {
  const { t, owner } = setup();
  const baseUrl = "https://mock.example/v2";
  vi.stubEnv("YCLOUD_API_BASE_URL", baseUrl + "/");
  vi.stubEnv("YCLOUD_API_KEY", "original");
  vi.stubEnv("WHATSAPP_SEND", "on");
  async function checkEndpoint() {
    expect(await t.run((ctx) => originalYCloud(ctx, "org_1"))).toMatchObject({ baseUrl });
    for (const order of [false, true]) {
      expect(await t.run((ctx) => sendingFor(ctx, "org_1", order))).toMatchObject({
        kind: "on", config: { baseUrl },
      });
    }
  }
  await checkEndpoint();
  await t.action(internal.integrations.initialize, {});
  vi.stubEnv("YCLOUD_API_KEY", undefined);
  await checkEndpoint();
  await owner.mutation(api.restaurants.save, saveSite);
  await owner.action(api.integrations.save, saveWhatsApp);
  expect(await t.run((ctx) => sendingFor(ctx, "org_2"))).toMatchObject({
    kind: "on", config: { baseUrl, apiKey: whatsapp.key },
  });
});

it.each([
  ["130497 · Business account is restricted from messaging users in this country.", { whatsappFailureReason: "country_restricted" }],
  ["131026 · Message undeliverable", {}],
] as const)("keeps provider details private for a failed booking confirmation (%s)", async (error, reason) => {
  const { t, primary } = setup();
  const { reservationId } = await t.mutation(api.reservations.create, {
    ...booking, phone: "+5511999990000",
  });
  const update = { externalId: reservationId, messageId: "msg", orgId: "org_1" };
  await t.mutation(internal.whatsapp.applyStatusUpdate, { ...update, status: "failed", error });
  expect(await t.query(api.reservations.confirmation, { reservationId })).toEqual({
    whatsappStatus: "failed", ...reason,
  });
  const { bookings } = await primary.query(api.reservations.listUpcoming, { from: date });
  expect(bookings[0]).toMatchObject({ status: "confirmed", whatsappError: error });

  await t.mutation(internal.whatsapp.applyStatusUpdate, { ...update, status: "delivered" });
  expect(await t.query(api.reservations.confirmation, { reservationId })).toEqual({
    whatsappStatus: "delivered",
  });
});

it("shares a resolved warning only with the restaurant, without changing WhatsApp delivery", async () => {
  const { t, primary, second } = setup();
  const colleague = t.withIdentity({ subject: "user_2", o: { id: "org_1", rol: "member" } });
  const { reservationId: id } = await t.mutation(api.reservations.create, booking);
  const update = { externalId: id, messageId: "msg", orgId: "org_1", status: "failed", error: "130497" };
  await t.mutation(internal.whatsapp.applyStatusUpdate, update);
  const resolve = api.reservations.setConfirmationResolved;
  const args = { id, expectedStatus: "failed" as const, resolved: true };
  await expect(t.mutation(resolve, args)).rejects.toThrow("No autenticado");
  await expect(second.mutation(resolve, args)).rejects.toThrow("ya no existe");

  await colleague.mutation(resolve, args);
  const record = await t.run((ctx) => ctx.db.get("reservations", id));
  expect(record?.confirmationResolution).toMatchObject({ by: "user_2", at: expect.any(Number) });
  vi.setSystemTime(Date.now() + 1000);
  await primary.mutation(resolve, args);
  await t.mutation(internal.whatsapp.applyStatusUpdate, update);
  const { bookings } = await primary.query(api.reservations.listUpcoming, { from: date });
  expect(bookings[0]).toMatchObject({
    confirmationResolvedAt: record?.confirmationResolution?.at,
    status: "confirmed", whatsappStatus: "failed", whatsappError: "130497",
  });
  expect(await t.query(api.reservations.confirmation, { reservationId: id })).toEqual({
    whatsappStatus: "failed", whatsappFailureReason: "country_restricted",
  });
  await primary.mutation(resolve, { ...args, resolved: false });
  const day = await colleague.query(api.reservations.listForDay, { date });
  expect(day.bookings[0].confirmationResolvedAt).toBeUndefined();

  await primary.mutation(api.reservations.setStatus, { id, status: "cancelled" });
  await expect(colleague.mutation(resolve, args)).rejects.toThrow("cambió");
});

it("keeps a new failure open when a stale tab resolves an older send", async () => {
  const { t, primary } = setup();
  const { reservationId: id } = await t.mutation(api.reservations.create, booking);
  const resolve = api.reservations.setConfirmationResolved;
  const args = { id, expectedStatus: "not_configured" as const, resolved: true };
  await primary.mutation(resolve, args);
  vi.setSystemTime(Date.now() + 1000);
  const { reservationId: repeat } = await t.mutation(api.reservations.create, booking);
  await expect(primary.mutation(resolve, args)).rejects.toThrow("cambió");
  const day = () => primary.query(api.reservations.listForDay, { date });
  const [row] = (await day()).bookings;
  expect(row.confirmationResolvedAt).toBeDefined();
  expect(row.repeats[0].confirmationResolvedAt).toBeUndefined();

  await primary.mutation(resolve, { ...args, id: repeat });
  await t.mutation(internal.whatsapp.applyStatusUpdate, {
    externalId: repeat, messageId: "new", orgId: "org_1", status: "failed",
  });
  expect((await day()).bookings[0].repeats[0].confirmationResolvedAt).toBeUndefined();
  await expect(primary.mutation(resolve, { ...args, id: repeat })).rejects.toThrow("cambió");

  await t.mutation(internal.whatsapp.applyStatusUpdate, {
    externalId: id, messageId: "original", orgId: "org_1", status: "delivered",
  });
  await expect(primary.mutation(resolve, { ...args, id: repeat, expectedStatus: "failed" }))
    .rejects.toThrow("cambió");
});

it("requires dedicated WhatsApp credentials and scopes delivery updates to the sender", async () => {
  const { t, owner } = setup();
  await owner.mutation(api.restaurants.save, saveSite);
  vi.stubEnv("YCLOUD_API_KEY", "original");
  vi.stubEnv("WHATSAPP_FROM", "+5491100000000");
  vi.stubEnv("WHATSAPP_SEND", "on");
  expect(await t.run((ctx) => sendingFor(ctx, "org_1"))).toMatchObject({
    kind: "on",
    config: { apiKey: "original" },
  });
  expect(await t.run((ctx) => sendingFor(ctx, "org_2"))).toMatchObject({ kind: "off" });
  await owner.action(api.integrations.save, saveWhatsApp);
  expect(await t.run((ctx) => sendingFor(ctx, "org_2"))).toMatchObject({
    kind: "on",
    config: { apiKey: whatsapp.key, from: whatsapp.from, templateName: "booking" },
  });
  expect(await t.run((ctx) => sendingFor(ctx, "org_2", true))).toMatchObject({ kind: "off" });
  const { reservationId } = await t.mutation(api.reservations.create, { ...booking, slug });
  const update = { externalId: reservationId, messageId: "msg", status: "delivered" };
  await t.mutation(internal.whatsapp.applyStatusUpdate, { ...update, orgId: "org_1" });
  expect(await t.query(api.reservations.confirmation, { slug, reservationId })).toMatchObject({
    whatsappStatus: "queued",
  });
  await t.mutation(internal.whatsapp.applyStatusUpdate, { ...update, orgId: "org_2" });
  expect(await t.query(api.reservations.confirmation, { slug, reservationId })).toMatchObject({
    whatsappStatus: "delivered",
  });
  vi.stubEnv("WHATSAPP_SEND", "off");
  expect(await t.run((ctx) => sendingFor(ctx, "org_2"))).toMatchObject({ kind: "off" });
});

it("routes provider events to the restaurant's signing key even after it unpublishes", async () => {
  const { t, owner } = setup();
  await owner.mutation(api.restaurants.save, {
    ...saveSite,
    profile: { ...profile, published: false },
  });
  vi.stubEnv("YCLOUD_WEBHOOK_SECRET", "original");
  vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", "original");
  for (const path of [
    "/webhooks/ycloud?",
    "/webhooks/mercadopago?type=order&data.id=ORD01234567&",
  ]) {
    const post = async (suffix: string) =>
      (await t.fetch(path + suffix, { method: "POST", body: "{}" })).status;
    expect(await post("restaurant=missing")).toBe(404);
    expect(await post("restaurant=norte")).toBe(503);
    expect(await post("")).toBe(401);
    await owner.action(
      api.integrations.save,
      path.includes("ycloud") ? saveWhatsApp : { ...savePayment, version: 1 },
    );
    expect(await post("restaurant=norte")).toBe(401);
  }
});

it("keeps existing Los Sabios data, photos and cancellation links without a profile or rewrite", async () => {
  const { t, primary, owner } = setup();
  const token = "z".repeat(43);
  const content = structuredClone(DEFAULT_MENU);
  content.beverages[0].flavors[0].image =
    "https://ab12cd34.public.blob.vercel-storage.com/menu/production/earlier.webp";
  await t.run(async (ctx) => {
    await ctx.db.insert("menus", {
      orgId: "org_1",
      content,
      version: 12,
      updatedBy: "original",
      updatedAt: Date.now(),
    });
    await ctx.db.insert("reservations", {
      ...booking,
      phone: "+5491128845383",
      orgId: "org_1",
      cancelToken: token,
      status: "confirmed",
      whatsapp: { status: "delivered", attempts: 1, updatedAt: Date.now() },
    });
  });
  await owner.mutation(api.restaurants.save, saveSite);
  expect(await primary.query(api.access.canUseAdmin)).toBe(true);
  expect(await t.query(api.access.restaurantOrganization)).toBe("org_1");
  expect(await t.query(api.menu.get, {})).toEqual(content);
  expect(await primary.mutation(api.menu.save, { version: 12, content })).toBe(13);
  expect(await t.query(api.reservations.cancelLink, { token })).toMatchObject({
    restaurant: null,
    state: "confirmed",
  });
  await t.mutation(api.reservations.cancelWithLink, { token });
  expect((await primary.query(api.reservations.listForDay, { date })).bookings[0].status).toBe(
    "cancelled",
  );
  expect((await owner.query(api.reservations.listForDay, { date })).bookings).toEqual([]);
});

it("validates public settings before publishing", async () => {
  const { owner } = setup();
  const hours = structuredClone(profile.hours);
  hours[0].lunch.end = "18:00";
  for (const invalid of [
    { slug: "../otro" },
    { logo: "http://example.org/logo.png" },
    { whatsapp: "abc" },
    { hours },
    { hours: [] },
    { color: "red" },
  ]) {
    await expect(
      owner.mutation(api.restaurants.save, {
        ...saveSite,
        profile: { ...profile, ...invalid },
      }),
    ).rejects.toThrow();
  }
  await owner.mutation(api.restaurants.save, {
    ...saveSite,
    profile: { ...profile, logo: "https://example.org/logo.png" },
  });
});

it("assigns exact custom domains separately from restaurant edits and publication", async () => {
  const { t, owner, thirdOwner } = setup();
  const domain = "norte.example";
  await owner.mutation(api.restaurants.save, saveSite);
  await thirdOwner.mutation(api.restaurants.save, {
    profile: { ...profile, slug: "sur" },
    expectedOrgId: "org_3",
  });
  for (const invalid of [
    "lossabios.com.ar",
    "WWW.LOSSABIOS.COM.AR.",
    "localhost",
    "127.0.0.1",
    "preview.vercel.app",
    "https://norte.example",
    "*.example.org",
    "norte.example/admin",
    "norte.example:443",
    "norte..example",
    "norte@example.org",
  ]) {
    await expect(
      t.mutation(internal.restaurants.setDomain, { slug, domain: invalid }),
    ).rejects.toThrow("Invalid");
  }
  await t.mutation(internal.restaurants.setDomain, { slug, domain: " Norte.Example. " });
  await expect(t.mutation(internal.restaurants.setDomain, { slug: "sur", domain })).rejects.toThrow(
    "assigned",
  );
  expect(await owner.query(api.restaurants.forStaff)).toMatchObject({ domain });
  expect(await owner.query(api.access.adminAccess)).toMatchObject({
    site: "https://norte.example/",
  });
  expect(await t.query(api.restaurants.get, { domain })).toMatchObject({ slug, domain });
  expect(await t.query(api.restaurants.get, { domain: "www.norte.example" })).toBeNull();
  expect(await t.query(api.restaurants.get, { domain: "unregistered.example" })).toBeNull();
  expect(await t.query(api.restaurants.get, { domain, slug: "sur" })).toBeNull();
  expect(await t.query(api.restaurants.get, {})).toBeNull();
  const { reservationId } = await t.mutation(api.reservations.create, { ...booking, slug });
  const token = "n".repeat(43);
  await t.run((ctx) => ctx.db.patch(reservationId, { cancelToken: token }));
  await owner.mutation(api.restaurants.save, {
    ...saveSite,
    profile: { ...profile, published: false },
  });
  expect(await t.query(api.restaurants.get, { domain })).toBeNull();
  expect(await t.query(api.reservations.cancelLink, { domain, token })).toMatchObject({
    restaurant: { domain, slug: null },
  });
  expect(await t.query(api.reservations.cancelLink, { domain: "sur.example", token })).toBeNull();
  expect(await t.query(api.reservations.cancelLink, { token })).toMatchObject({
    restaurant: { domain },
  });
  await owner.mutation(api.restaurants.save, saveSite);
  expect(await t.query(api.restaurants.get, { domain })).toMatchObject({ slug });
  await t.mutation(internal.restaurants.setDomain, { slug, domain: null });
  expect(await t.query(api.restaurants.get, { domain })).toBeNull();
  expect(await owner.query(api.access.adminAccess)).toMatchObject({ site: "/r/norte" });
  expect(await t.query(api.restaurants.get, { slug })).toMatchObject({ domain: null });
});

it("limits credential edits to the active owner, stores ciphertext and only returns setup status", async () => {
  const { t, owner, thirdOwner, second } = setup();
  await owner.mutation(api.restaurants.save, saveSite);
  await expect(second.query(api.integrations.settings)).rejects.toThrow();
  for (const client of [t, second, thirdOwner])
    await expect(client.action(api.integrations.save, savePayment)).rejects.toThrow();
  await owner.action(api.integrations.save, savePayment);
  await expect(owner.action(api.integrations.save, saveWhatsApp)).rejects.toThrow("cambiaron");
  await owner.action(api.integrations.save, { ...saveWhatsApp, version: 1 });
  const ui = await owner.query(api.integrations.settings);
  const storage = await t.query(internal.integrations.load, { orgId: "org_2" });
  expect(ui).toMatchObject({
    version: 2,
    payments: true,
    whatsapp: true,
    orderWhatsapp: false,
    webhooks: {
      payment: "https://example.convex.site/webhooks/mercadopago?restaurant=norte",
      whatsapp: "https://example.convex.site/webhooks/ycloud?restaurant=norte",
    },
  });
  for (const value of [
    ui,
    storage,
    await t.query(api.restaurants.get, { slug }),
    await second.query(api.restaurants.forStaff),
  ])
    expect(JSON.stringify(value)).not.toContain("private-");
  expect(await thirdOwner.query(api.integrations.settings)).toMatchObject({
    payment: null,
    messaging: null,
  });
  await owner.action(api.integrations.save, {
    ...savePayment,
    version: 2,
    input: { payment: { ...payment, token: "", secret: "replaced" } },
  });
  expect(await t.run((ctx) => paymentFor(ctx, "org_2"))).toMatchObject({
    accessToken: payment.token,
  });
  expect(await t.run((ctx) => webhookSecret(ctx, "org_2", "payment"))).toBe("replaced");
  expect(await t.run((ctx) => webhookSecret(ctx, "org_2", "whatsapp"))).toBe(whatsapp.secret);
});

it("imports the original credentials once and keeps the original links without organization environment variables", async () => {
  const { t, primary } = setup();
  vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "old-token");
  vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", "old-signing");
  vi.stubEnv("YCLOUD_API_KEY", "old-key");
  vi.stubEnv("YCLOUD_WEBHOOK_SECRET", "old-y-signing");
  vi.stubEnv("WHATSAPP_FROM", "+5491100000000");
  await t.action(internal.integrations.initialize, {});
  for (const name of [
    "MERCADOPAGO_ACCESS_TOKEN",
    "MERCADOPAGO_WEBHOOK_SECRET",
    "YCLOUD_API_KEY",
    "YCLOUD_WEBHOOK_SECRET",
    "WHATSAPP_FROM",
    "RESTAURANT_ORG_ID",
  ])
    vi.stubEnv(name, undefined);
  expect(await t.query(api.access.restaurantOrganization)).toBe("org_1");
  expect(await primary.query(api.access.adminAccess)).toMatchObject({ isPrimary: true });
  expect(await t.run((ctx) => paymentFor(ctx, "org_1"))).toMatchObject({
    accessToken: "old-token",
  });
  expect(await t.run((ctx) => sendingFor(ctx, "org_1", true))).toMatchObject({
    kind: "on",
    config: {
      apiKey: "old-key",
      from: "+5491100000000",
      templateName: "pedido_navidad_confirmado",
    },
  });
  expect(await t.run((ctx) => webhookSecret(ctx, "org_1", "whatsapp"))).toBe("old-y-signing");
  expect(await t.run((ctx) => webhookSecret(ctx, "org_1", "payment"))).toBe("old-signing");
  expect((await primary.query(api.integrations.settings)).webhooks?.payment).toBe(
    "https://example.convex.site/webhooks/mercadopago",
  );
  await primary.action(api.integrations.save, {
    ...savePayment,
    expectedOrgId: "org_1",
    version: 1,
  });
  await t.action(internal.integrations.initialize, { primaryOrgId: "org_1" });
  expect(await t.run((ctx) => paymentFor(ctx, "org_1"))).toMatchObject({
    accessToken: payment.token,
  });
});

it("supports a fresh installation and refuses incomplete provider setup", async () => {
  const { t, primary, owner } = setup();
  vi.stubEnv("RESTAURANT_ORG_ID", undefined);
  await t.action(internal.integrations.initialize, { primaryOrgId: "org_1" });
  await expect(
    t.action(internal.integrations.initialize, { primaryOrgId: "org_2" }),
  ).rejects.toThrow("assigned");
  await primary.action(api.integrations.save, {
    ...savePayment,
    expectedOrgId: "org_1",
    version: 1,
  });
  expect(await t.query(api.access.restaurantOrganization)).toBe("org_1");
  await expect(owner.action(api.integrations.save, savePayment)).rejects.toThrow("sitio");
  await owner.mutation(api.restaurants.save, saveSite);
  await expect(
    owner.action(api.integrations.save, {
      ...savePayment,
      input: { payment: { ...payment, secret: "" } },
    }),
  ).rejects.toThrow("credenciales");
  await expect(
    owner.action(api.integrations.save, {
      ...saveWhatsApp,
      input: { whatsapp: { ...whatsapp, bookingNotes: "" } },
    }),
  ).rejects.toThrow("plantillas");
  vi.stubEnv("INTEGRATIONS_MASTER_KEY", undefined);
  await expect(owner.action(api.integrations.save, savePayment)).rejects.toThrow("guardado");
  expect(await primary.query(api.integrations.settings)).toMatchObject({
    payments: false,
    canSave: false,
  });
});

it("keeps order templates independent and lets an owner pause sends while retaining credentials", async () => {
  const { owner, t } = setup();
  await owner.mutation(api.restaurants.save, saveSite);
  const w = {
    ...whatsapp,
    booking: "",
    bookingNotes: "",
    order: "orders",
    orderNotes: "order_notes",
  };
  await owner.action(api.integrations.save, { ...saveWhatsApp, input: { whatsapp: w } });
  expect(await t.run((ctx) => sendingFor(ctx, "org_2"))).toMatchObject({ kind: "off" });
  expect(await t.run((ctx) => sendingFor(ctx, "org_2", true))).toMatchObject({
    kind: "on",
    config: { apiKey: w.key, templateName: "orders", notesTemplateName: "order_notes" },
  });
  await owner.action(api.integrations.save, {
    ...saveWhatsApp,
    version: 1,
    input: { whatsapp: { ...w, enabled: false, key: "", secret: "" } },
  });
  expect(await t.run((ctx) => sendingFor(ctx, "org_2", true))).toMatchObject({ kind: "off" });
  expect(await t.run((ctx) => webhookSecret(ctx, "org_2", "whatsapp"))).toBe(w.secret);
});

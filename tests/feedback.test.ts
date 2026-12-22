import { defineTestApp } from "convex-test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import schema from "../convex/schema";
import * as feedback from "../convex/feedback";
import { normalizeAnswer, parseSource, type Answer } from "../convex/lib/feedback";

const { api, createTest } = defineTestApp({ schema }).defineModules({ feedback });
const requestId = "a".repeat(32);
const input: Answer & { requestId: string } = {
  source: "pedido",
  service: "both",
  frequency: "weekly",
  area: "  Villa   Crespo ",
  categories: [],
  requestId,
};
const paginationOpts = { cursor: null, numItems: 10 };
const range = { from: "", to: "9999-12-31", paginationOpts };
const member = { subject: "staff", org_id: "sabios" };
const admin = { ...member, org_role: "org:admin" };
const signup = { phone: "011 15 1234-5678", language: "es", consent: true } as const;

beforeEach(() => {
  vi.stubEnv("RESTAURANT_ORG_ID", "sabios");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it("accepts free text or categories alone and ignores arbitrary source identifiers", () => {
  expect(parseSource("mesa")).toBe("mesa");
  expect(parseSource("constructor")).toBe("direct");
  expect(parseSource("a private order id")).toBe("direct");
  expect(normalizeAnswer({ source: "menu", categories: [], comment: "  más té " })?.comment).toBe(
    "más té",
  );
  expect(normalizeAnswer({ source: "mesa", categories: ["desserts"] })).toBeTruthy();
});

it("rejects empty, oversized or contradictory answers", async () => {
  const t = createTest();
  const invalid: Partial<Answer>[] = [
    { comment: "  " },
    { comment: "x".repeat(701) },
    { categories: ["hours", "hours"] },
    { service: "pickup", area: "Flores" },
    { service: "neither", frequency: "once" },
    { service: "both", budget: 2.5 },
    { service: "pickup", categories: ["hours"] },
    { service: "delivery", budget: -10 },
  ];
  for (const item of invalid) {
    await expect(
      t.mutation(api.feedback.submit, { requestId, source: "direct", categories: [], ...item }),
    ).rejects.toThrow();
  }
});

it("saves one answer on retries and lets only restaurant staff see it and change its status", async () => {
  const t = createTest();
  const staff = t.withIdentity(member);
  await t.mutation(api.feedback.submit, input);
  await t.mutation(api.feedback.submit, input);
  await expect(t.query(api.feedback.list, range)).rejects.toThrow();
  await expect(
    t.withIdentity({ ...admin, org_id: "other" }).query(api.feedback.list, range),
  ).rejects.toThrow();
  const rows = (await staff.query(api.feedback.list, range)).page;
  expect(rows).toHaveLength(1);
  const [row] = rows;
  expect(row).toMatchObject({ source: "pedido", area: "Villa Crespo", status: "new" });
  expect(row).not.toHaveProperty("phone");
  expect(row).not.toHaveProperty("requestId");
  expect(row).not.toHaveProperty("_creationTime");
  await expect(
    t.mutation(api.feedback.setStatus, { id: row._id, status: "reviewed" }),
  ).rejects.toThrow();
  await staff.mutation(api.feedback.setStatus, { id: row._id, status: "implemented" });
  const today = { ...range, from: row.date, to: row.date };
  expect((await staff.query(api.feedback.list, today)).page[0].status).toBe("implemented");
  expect((await staff.query(api.feedback.list, { ...range, to: "2000-01-01" })).page).toHaveLength(
    0,
  );
  expect(
    (await t.withIdentity(admin).query(api.feedback.signups, { paginationOpts })).page,
  ).toHaveLength(0);
});

it("requires consent and a valid phone, stores a separate unique signup and supports removal by an owner", async () => {
  const t = createTest();
  const owner = t.withIdentity(admin);
  const staff = t.withIdentity(member);
  await expect(t.mutation(api.feedback.subscribe, { ...signup, phone: "123" })).rejects.toThrow();
  // @ts-expect-error Exercise the public mutation validator without consent.
  await expect(t.mutation(api.feedback.subscribe, { ...signup, consent: false })).rejects.toThrow();
  await t.mutation(api.feedback.subscribe, signup);
  await t.mutation(api.feedback.subscribe, { ...signup, phone: "+5491112345678" });
  await expect(t.query(api.feedback.signups, { paginationOpts })).rejects.toThrow();
  await expect(staff.query(api.feedback.signups, { paginationOpts })).rejects.toThrow();
  const rows = (await owner.query(api.feedback.signups, { paginationOpts })).page;
  expect(rows).toHaveLength(1);
  const [row] = rows;
  expect(row.phone).toBe("+5491112345678");
  expect(row).not.toHaveProperty("_creationTime");
  const stored = await t.run((ctx) => ctx.db.get(row._id));
  expect(stored?.consent).toBe("online-orders-launch-v1");
  expect(row).not.toHaveProperty("requestId");
  expect((await staff.query(api.feedback.list, range)).page).toHaveLength(0);
  await expect(staff.mutation(api.feedback.removeSignup, { id: row._id })).rejects.toThrow();
  await owner.mutation(api.feedback.removeSignup, { id: row._id });
  expect((await owner.query(api.feedback.signups, { paginationOpts })).page).toHaveLength(0);
});

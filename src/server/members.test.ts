import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  addMemberByEmail,
  checkMembership,
  claimPendingMembership,
  listPendingMembers,
  normalizeEmail,
  removePendingMember,
  restaurantsForUser,
  run,
  type MembersApi,
} from "./members.ts";

type FakeUser = Awaited<ReturnType<MembersApi["users"]["getUser"]>>;

const ORG = "org_1";

function user(
  id: string,
  email: string,
  { name = [null, null] as [string | null, string | null], verified = true } = {},
): FakeUser {
  return {
    id,
    firstName: name[0],
    lastName: name[1],
    emailAddresses: [
      {
        emailAddress: email,
        verification: { status: verified ? "verified" : "unverified" },
      },
    ],
  };
}

const ana = user("user_ana", "ana@example.com", { name: ["Ana", "Pérez"] });

/** Clerk's deep merge of metadata: objects merge, `null` deletes a key. */
function mergePatch(target: unknown, patch: unknown): unknown {
  if (typeof patch !== "object" || patch === null) return patch;
  const out: Record<string, unknown> =
    typeof target === "object" && target !== null
      ? { ...(target as Record<string, unknown>) }
      : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else out[key] = mergePatch(out[key], value);
  }
  return out;
}

const clerkError = (code: string) =>
  Object.assign(new Error(code), { errors: [{ code, message: code }] });

function fakeClerk({
  users = [ana],
  pending,
  members = [],
  createError,
  updateError,
}: {
  users?: FakeUser[];
  pending?: Record<string, unknown>;
  /** Ids of the users already in the organization. */
  members?: string[];
  createError?: unknown;
  updateError?: unknown;
} = {}) {
  const memberIds = new Set(members);
  let metadata: Record<string, unknown> = {
    unrelated: "kept",
    ...(pending ? { pendingMembers: pending } : {}),
  };
  const getUser = vi.fn(async (id: string) => {
    const found = users.find((u) => u.id === id);
    if (!found) throw new Error("not found");
    return found;
  });
  const createOrganizationMembership = vi.fn(
    async ({ userId }: { userId: string }) => {
      if (createError) throw createError;
      memberIds.add(userId);
      return {};
    },
  );
  const clerk: MembersApi = {
    users: {
      getUserList: vi.fn(async ({ emailAddress }) => ({
        data: users.filter((u) =>
          u.emailAddresses.some((e) =>
            emailAddress.includes(e.emailAddress.toLowerCase()),
          ),
        ),
      })),
      getUser,
    },
    organizations: {
      getOrganization: vi.fn(async () => ({ privateMetadata: metadata })),
      updateOrganizationMetadata: vi.fn(async (_id, { privateMetadata }) => {
        if (updateError) throw updateError;
        metadata = mergePatch(metadata, privateMetadata) as Record<string, unknown>;
        return {};
      }),
      createOrganizationMembership,
      getOrganizationMembershipList: vi.fn(async ({ userId }) => ({
        data: userId
          .filter((id: string) => memberIds.has(id))
          .map(() => ({ organization: { name: "Centro" } })),
      })),
    },
  };
  return {
    clerk,
    getUser,
    createOrganizationMembership,
    metadata: () => metadata,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-21T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  Ana.Perez@Example.com ")).toBe("ana.perez@example.com");
  });

  it("refuses what can't be an address", () => {
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail("ana")).toBeNull();
    expect(normalizeEmail("ana@example")).toBeNull();
    expect(normalizeEmail("ana perez@example.com")).toBeNull();
  });
});

describe("addMemberByEmail", () => {
  it("adds the account with that address as a member", async () => {
    const { clerk, createOrganizationMembership } = fakeClerk();
    await expect(
      run(clerk, addMemberByEmail({ organizationId: ORG, email: " Ana@Example.com" })),
    ).resolves.toEqual({ status: "added", name: "Ana Pérez" });
    expect(createOrganizationMembership).toHaveBeenCalledWith({
      organizationId: ORG,
      userId: "user_ana",
      role: "org:member",
    });
  });

  it("names a nameless account by its address", async () => {
    const { clerk } = fakeClerk({ users: [user("user_x", "x@example.com")] });
    await expect(
      run(clerk, addMemberByEmail({ organizationId: ORG, email: "x@example.com" })),
    ).resolves.toEqual({ status: "added", name: "x@example.com" });
  });

  it("leaves someone without an account pending", async () => {
    const { clerk, createOrganizationMembership, metadata } = fakeClerk({
      users: [],
    });
    await expect(
      run(clerk, addMemberByEmail({ organizationId: ORG, email: "Nueva@Example.com" })),
    ).resolves.toEqual({ status: "pending", email: "nueva@example.com" });
    expect(createOrganizationMembership).not.toHaveBeenCalled();
    expect(metadata()).toEqual({
      unrelated: "kept",
      pendingMembers: { "nueva@example.com": { addedAt: Date.now() } },
    });
  });

  it("keeps the first date when the same address is added again", async () => {
    const { clerk, metadata } = fakeClerk({
      users: [],
      pending: { "nueva@example.com": { addedAt: 1 } },
    });
    await expect(
      run(clerk, addMemberByEmail({ organizationId: ORG, email: "nueva@example.com" })),
    ).resolves.toEqual({ status: "pending", email: "nueva@example.com" });
    expect(metadata().pendingMembers).toEqual({ "nueva@example.com": { addedAt: 1 } });
  });

  it("clears a pending entry once the account exists", async () => {
    const { clerk, metadata } = fakeClerk({
      pending: { "ana@example.com": { addedAt: 1 }, "otro@example.com": { addedAt: 2 } },
    });
    await run(clerk, addMemberByEmail({ organizationId: ORG, email: "ana@example.com" }));
    expect(metadata().pendingMembers).toEqual({ "otro@example.com": { addedAt: 2 } });
  });

  it("leaves the address pending when only an unverified account has it", async () => {
    const { clerk, createOrganizationMembership } = fakeClerk({
      users: [user("user_x", "ana@example.com", { verified: false })],
    });
    await expect(
      run(clerk, addMemberByEmail({ organizationId: ORG, email: "ana@example.com" })),
    ).resolves.toEqual({ status: "pending", email: "ana@example.com" });
    expect(createOrganizationMembership).not.toHaveBeenCalled();
  });

  it("keeps a pending address as it was when the team is full", async () => {
    const { clerk, metadata } = fakeClerk({
      pending: { "ana@example.com": { addedAt: 1 } },
      createError: clerkError("organization_membership_quota_exceeded"),
    });
    await expect(
      run(clerk, addMemberByEmail({ organizationId: ORG, email: "ana@example.com" })),
    ).resolves.toEqual({ status: "limit_reached" });
    expect(metadata().pendingMembers).toEqual({ "ana@example.com": { addedAt: 1 } });
  });

  it("adds nobody whose pending address couldn't be cleared", async () => {
    const { clerk, createOrganizationMembership } = fakeClerk({
      pending: { "ana@example.com": { addedAt: 1 } },
      updateError: new TypeError("Failed to fetch"),
    });
    await expect(
      run(clerk, addMemberByEmail({ organizationId: ORG, email: "ana@example.com" })),
    ).rejects.toThrow("Failed to fetch");
    expect(createOrganizationMembership).not.toHaveBeenCalled();
  });

  it("clears every pending address the account has verified", async () => {
    const both: FakeUser = {
      ...ana,
      emailAddresses: [
        { emailAddress: "ana@example.com", verification: { status: "verified" } },
        { emailAddress: "ana@example.org", verification: { status: "verified" } },
      ],
    };
    const { clerk, metadata } = fakeClerk({
      users: [both],
      pending: {
        "ana@example.com": { addedAt: 1 },
        "ana@example.org": { addedAt: 2 },
        "otro@example.com": { addedAt: 3 },
      },
    });
    await run(clerk, addMemberByEmail({ organizationId: ORG, email: "ana@example.com" }));
    expect(metadata().pendingMembers).toEqual({ "otro@example.com": { addedAt: 3 } });
  });

  it("asks Clerk nothing for an invalid address", async () => {
    const { clerk } = fakeClerk();
    await expect(
      run(clerk, addMemberByEmail({ organizationId: ORG, email: "ana" })),
    ).resolves.toEqual({ status: "invalid_email" });
    expect(clerk.users.getUserList).not.toHaveBeenCalled();
  });

  it("recognizes someone already in the team", async () => {
    const { clerk } = fakeClerk({
      createError: clerkError("already_a_member_in_organization"),
    });
    await expect(
      run(clerk, addMemberByEmail({ organizationId: ORG, email: "ana@example.com" })),
    ).resolves.toEqual({ status: "already_member", name: "Ana Pérez" });
  });

  it("recognizes the cap on members", async () => {
    const { clerk } = fakeClerk({
      createError: clerkError("organization_membership_quota_exceeded"),
    });
    await expect(
      run(clerk, addMemberByEmail({ organizationId: ORG, email: "ana@example.com" })),
    ).resolves.toEqual({ status: "limit_reached" });
  });

  it("lets any other failure through", async () => {
    const offline = new TypeError("Failed to fetch");
    const { clerk } = fakeClerk({ createError: offline });
    await expect(
      run(clerk, addMemberByEmail({ organizationId: ORG, email: "ana@example.com" })),
    ).rejects.toBe(offline);
  });
});

describe("listPendingMembers", () => {
  it("lists them oldest first, skipping removed leftovers", async () => {
    const { clerk } = fakeClerk({
      pending: {
        "b@example.com": { addedAt: 20 },
        "gone@example.com": null,
        "a@example.com": { addedAt: 10 },
      },
    });
    await expect(run(clerk, listPendingMembers(ORG))).resolves.toEqual([
      { email: "a@example.com", addedAt: 10 },
      { email: "b@example.com", addedAt: 20 },
    ]);
  });

  it("is empty for an organization that never had any", async () => {
    const { clerk } = fakeClerk();
    await expect(run(clerk, listPendingMembers(ORG))).resolves.toEqual([]);
  });
});

describe("removePendingMember", () => {
  it("takes only that address off the list", async () => {
    const { clerk, metadata } = fakeClerk({
      pending: { "a@example.com": { addedAt: 10 }, "b@example.com": { addedAt: 20 } },
    });
    await run(clerk, removePendingMember({ organizationId: ORG, email: "A@example.com" }));
    expect(metadata()).toEqual({
      unrelated: "kept",
      pendingMembers: { "b@example.com": { addedAt: 20 } },
    });
  });
});

describe("claimPendingMembership", () => {
  const nueva = user("user_nueva", "Nueva@Example.com");

  it("joins someone whose verified address is pending", async () => {
    const { clerk, createOrganizationMembership, metadata } = fakeClerk({
      users: [nueva],
      pending: { "nueva@example.com": { addedAt: 1 } },
    });
    await expect(
      run(clerk, claimPendingMembership({ organizationId: ORG, userId: "user_nueva" })),
    ).resolves.toEqual({ joined: true });
    expect(createOrganizationMembership).toHaveBeenCalledWith({
      organizationId: ORG,
      userId: "user_nueva",
      role: "org:member",
    });
    expect(metadata()).toEqual({ unrelated: "kept", pendingMembers: {} });
  });

  it("ignores an address that isn't verified", async () => {
    const { clerk, createOrganizationMembership } = fakeClerk({
      users: [user("user_x", "nueva@example.com", { verified: false })],
      pending: { "nueva@example.com": { addedAt: 1 } },
    });
    await expect(
      run(clerk, claimPendingMembership({ organizationId: ORG, userId: "user_x" })),
    ).resolves.toEqual({ joined: false });
    expect(createOrganizationMembership).not.toHaveBeenCalled();
  });

  it("leaves anyone else out", async () => {
    const { clerk, createOrganizationMembership } = fakeClerk({
      users: [ana],
      pending: { "nueva@example.com": { addedAt: 1 } },
    });
    await expect(
      run(clerk, claimPendingMembership({ organizationId: ORG, userId: "user_ana" })),
    ).resolves.toEqual({ joined: false });
    expect(createOrganizationMembership).not.toHaveBeenCalled();
  });

  it("doesn't look the user up when nobody is pending", async () => {
    const { clerk, getUser } = fakeClerk({ users: [nueva] });
    await expect(
      run(clerk, claimPendingMembership({ organizationId: ORG, userId: "user_nueva" })),
    ).resolves.toEqual({ joined: false });
    expect(getUser).not.toHaveBeenCalled();
  });

  it("keeps them pending while the team is full", async () => {
    const { clerk, metadata } = fakeClerk({
      users: [nueva],
      pending: { "nueva@example.com": { addedAt: 1 } },
      createError: clerkError("organization_membership_quota_exceeded"),
    });
    await expect(
      run(clerk, claimPendingMembership({ organizationId: ORG, userId: "user_nueva" })),
    ).resolves.toEqual({ joined: false });
    expect(metadata().pendingMembers).toEqual({ "nueva@example.com": { addedAt: 1 } });
  });

  it("joins nobody whose pending address couldn't be cleared", async () => {
    // Otherwise a member removed later could rejoin by signing in again.
    const { clerk, createOrganizationMembership } = fakeClerk({
      users: [nueva],
      pending: { "nueva@example.com": { addedAt: 1 } },
      updateError: new TypeError("Failed to fetch"),
    });
    await expect(
      run(clerk, claimPendingMembership({ organizationId: ORG, userId: "user_nueva" })),
    ).rejects.toThrow("Failed to fetch");
    expect(createOrganizationMembership).not.toHaveBeenCalled();
  });

  it("leaves them out, not pending, when joining fails", async () => {
    const { clerk, metadata } = fakeClerk({
      users: [nueva],
      pending: { "nueva@example.com": { addedAt: 1 } },
      createError: new TypeError("Failed to fetch"),
    });
    await expect(
      run(clerk, claimPendingMembership({ organizationId: ORG, userId: "user_nueva" })),
    ).rejects.toThrow("Failed to fetch");
    expect(metadata().pendingMembers).toEqual({});
  });

  it("counts someone added meanwhile as joined", async () => {
    const { clerk, metadata } = fakeClerk({
      users: [nueva],
      pending: { "nueva@example.com": { addedAt: 1 } },
      createError: clerkError("already_a_member_in_organization"),
    });
    await expect(
      run(clerk, claimPendingMembership({ organizationId: ORG, userId: "user_nueva" })),
    ).resolves.toEqual({ joined: true });
    expect(metadata().pendingMembers).toEqual({});
  });
});

describe("checkMembership", () => {
  const nueva = user("user_nueva", "nueva@example.com");

  it("joins someone pending and says they are in", async () => {
    const { clerk } = fakeClerk({
      users: [nueva],
      pending: { "nueva@example.com": { addedAt: 1 } },
    });
    await expect(
      run(clerk, checkMembership({ organizationId: ORG, userId: "user_nueva" })),
    ).resolves.toEqual({ id: ORG, name: "Centro" });
  });

  it("recognizes someone the owner added directly", async () => {
    const { clerk } = fakeClerk({ users: [nueva], members: ["user_nueva"] });
    await expect(
      run(clerk, checkMembership({ organizationId: ORG, userId: "user_nueva" })),
    ).resolves.toEqual({ id: ORG, name: "Centro" });
  });

  it("says no for someone neither pending nor added", async () => {
    const { clerk } = fakeClerk({ users: [nueva] });
    await expect(
      run(clerk, checkMembership({ organizationId: ORG, userId: "user_nueva" })),
    ).resolves.toBeNull();
  });

  it("lets a failure through instead of saying no", async () => {
    const { clerk } = fakeClerk({ users: [nueva] });
    vi.mocked(clerk.organizations.getOrganizationMembershipList).mockRejectedValue(
      new TypeError("Failed to fetch"),
    );
    await expect(
      run(clerk, checkMembership({ organizationId: ORG, userId: "user_nueva" })),
    ).rejects.toThrow("Failed to fetch");
  });
});

it("reuses pending candidates across switches but checks current Clerk membership each time", async () => {
  const { clerk, createOrganizationMembership } = fakeClerk({
    pending: { "ana@example.com": { addedAt: 1 } },
  });
  const getOrganizationList = vi.fn(async ({ offset }: { offset: number }) => ({
    data: offset === 0
      ? [{ id: "org_3", privateMetadata: { pendingMembers: { "other@example.com": {} } } }]
      : [{ id: "org_2", privateMetadata: { pendingMembers: { "ana@example.com": {} } } }],
    totalCount: 2,
  }));
  const directory = {
    users: {
      ...clerk.users,
      getOrganizationMembershipList: vi.fn(async ({ offset }: { offset: number }) => ({
        data: [{ organization: { id: "org_" + offset, name: "Restaurant " + offset } }],
        totalCount: 2,
      })),
    },
    organizations: { ...clerk.organizations, getOrganizationList },
  };
  const request = restaurantsForUser(directory, ana.id);
  // The independent reads start before either result is available.
  expect(directory.users.getOrganizationMembershipList).toHaveBeenCalledTimes(1);
  expect(directory.users.getUser).toHaveBeenCalledTimes(1);
  const result = await request;
  expect(directory.users.getUser).toHaveBeenCalledTimes(1);
  expect(result.restaurants.map((r) => r.id)).toEqual(["org_0", "org_1", "org_2"]);
  expect(result.incomplete).toBe(false);
  expect(getOrganizationList).toHaveBeenCalledTimes(2);

  // The invitation was consumed, and the owner has since removed Ana.
  vi.mocked(clerk.organizations.getOrganizationMembershipList).mockResolvedValue({ data: [] });
  const again = await restaurantsForUser(directory, ana.id);
  expect(again.restaurants.map((r) => r.id)).toEqual(["org_0", "org_1"]);
  expect(createOrganizationMembership).toHaveBeenCalledTimes(1);
  expect(directory.users.getOrganizationMembershipList).toHaveBeenCalledTimes(4);
  expect(getOrganizationList).toHaveBeenCalledTimes(2);

  vi.advanceTimersByTime(30_001);
  await Promise.all([restaurantsForUser(directory, ana.id), restaurantsForUser(directory, ana.id)]);
  expect(getOrganizationList).toHaveBeenCalledTimes(4);
  expect(directory.users.getUser).toHaveBeenCalledTimes(4);
});

it("doesn't claim an invitation when the membership list fails", async () => {
  const { clerk, createOrganizationMembership } = fakeClerk({
    pending: { "ana@example.com": { addedAt: 1 } },
  });
  const directory = {
    users: {
      ...clerk.users,
      getOrganizationMembershipList: vi.fn().mockRejectedValue(new Error("unavailable")),
    },
    organizations: {
      ...clerk.organizations,
      getOrganizationList: vi.fn().mockResolvedValue({
        data: [{ id: ORG, privateMetadata: { pendingMembers: { "ana@example.com": {} } } }],
        totalCount: 1,
      }),
    },
  };
  await expect(restaurantsForUser(directory, ana.id)).rejects.toThrow("unavailable");
  expect(createOrganizationMembership).not.toHaveBeenCalled();
  expect(clerk.organizations.updateOrganizationMetadata).not.toHaveBeenCalled();
});

it("keeps the user's existing restaurants when the verified-address read fails", async () => {
  const { clerk, getUser } = fakeClerk();
  getUser.mockRejectedValueOnce(new Error("unavailable"));
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const organization = { id: ORG, name: "Centro" };
  const directory = {
    users: {
      ...clerk.users,
      getOrganizationMembershipList: vi.fn().mockResolvedValue({ data: [{ organization }], totalCount: 1 }),
    },
    organizations: { ...clerk.organizations, getOrganizationList: vi.fn() },
  };
  try {
    await expect(restaurantsForUser(directory, ana.id)).resolves.toEqual({
      restaurants: [organization], incomplete: true,
    });
    expect(directory.organizations.getOrganizationList).not.toHaveBeenCalled();
  } finally {
    error.mockRestore();
  }
});

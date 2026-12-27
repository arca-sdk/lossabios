/**
 * Adding staff to the restaurant by the email of their Google account.
 *
 * Clerk's own invitations are emailed, so they only work with Email turned on
 * in the Clerk dashboard; the staff sign in with Google alone. Instead:
 *
 * - Someone who already signed in with Google (Clerk keeps that account's
 *   address on the user even with Email off) is added to the organization
 *   right away.
 * - Anyone else is written down as pending, in the organization's private
 *   metadata (only the Backend API reads it). The first time they sign in
 *   with Google and land in the admin without a restaurant, their verified
 *   address is looked up there and they join (`claimPendingMembership`).
 *
 * The server functions in ./functions.ts check who is calling; this file is
 * the part that talks to Clerk, kept apart so it can be tested without it.
 */

import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

interface ClerkUser {
  id: string;
  firstName: string | null;
  lastName: string | null;
  emailAddresses: Array<{
    emailAddress: string;
    verification: { status: string } | null;
  }>;
}

/** The slice of Clerk's backend client this needs (`clerkClient()` fits it). */
export interface MembersApi {
  users: {
    getUserList(params: { emailAddress: string[]; limit: number }): Promise<{ data: ClerkUser[] }>;
    getUser(userId: string): Promise<ClerkUser>;
  };
  organizations: {
    getOrganization(params: {
      organizationId: string;
    }): Promise<{ privateMetadata: Record<string, unknown> | undefined }>;
    updateOrganizationMetadata(
      organizationId: string,
      params: { privateMetadata: Record<string, unknown> },
    ): Promise<unknown>;
    createOrganizationMembership(params: {
      organizationId: string;
      userId: string;
      role: "org:member";
    }): Promise<unknown>;
    getOrganizationMembershipList(params: {
      organizationId: string;
      userId: string[];
      limit: number;
    }): Promise<{ data: Array<{ organization: { name: string } }> }>;
  };
}

class ClerkMembers extends Context.Service<ClerkMembers, MembersApi>()("lossabios/ClerkMembers") {}

const decodeErrors = Schema.decodeUnknownOption(
  Schema.Struct({
    errors: Schema.Array(Schema.Struct({ code: Schema.String })),
  }),
);

class ClerkError extends Schema.TaggedError<ClerkError>()("ClerkError", {
  operation: Schema.Literals([
    "findUsers",
    "getUser",
    "readPending",
    "writePending",
    "join",
    "listMemberships",
  ]),
  code: Schema.optional(Schema.String),
  cause: Schema.Defect(),
}) {}

function call<A>(operation: ClerkError["operation"], request: (clerk: MembersApi) => Promise<A>) {
  return ClerkMembers.use((clerk) =>
    Effect.tryPromise({
      try: () => request(clerk),
      catch: (cause) =>
        new ClerkError({
          operation,
          code: Option.getOrUndefined(decodeErrors(cause))?.errors[0]?.code,
          cause,
        }),
    }),
  );
}

/** Bind the calling request's client and pass unexpected SDK errors through unchanged. */
export function run<A>(clerk: MembersApi, program: Effect.Effect<A, ClerkError, ClerkMembers>) {
  return Effect.runPromiseWith(ClerkMembers.context(clerk))(
    program.pipe(Effect.mapError((error) => error.cause)),
  );
}

export type AddMemberResult =
  | { status: "added"; name: string }
  | { status: "already_member"; name: string }
  /** Nobody has signed in with that address yet; they join when they do. */
  | { status: "pending"; email: string }
  /** The Clerk instance's cap on members per organization. */
  | { status: "limit_reached" }
  | { status: "invalid_email" };

export interface PendingMember {
  email: string;
  /** When the owner added them, in ms since the epoch. */
  addedAt: number;
}

/**
 * Where the pending addresses live in the organization's private metadata:
 * `{ [email]: { addedAt } }`. Keyed by address so that removing one is
 * setting it to `null`, which Clerk's deep merge deletes.
 */
const PENDING_KEY = "pendingMembers";

type MemberEmail = { organizationId: string; email: string };
type MemberAccount = { organizationId: string; userId: string };

/** Lowercased and trimmed, or null when it can't be an email address. */
export function normalizeEmail(input: string): string | null {
  const email = input.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/**
 * Adds the account with `email` to `organizationId` as a `member`, or, when
 * nobody has signed in with that address yet, leaves it pending. Whoever
 * should be an owner too is promoted afterwards in Clerk's member list.
 */
export const addMemberByEmail = Effect.fn("Members.addMemberByEmail")(function* ({
  organizationId,
  email: input,
}: MemberEmail): Effect.fn.Return<AddMemberResult, ClerkError, ClerkMembers> {
  const email = normalizeEmail(input);
  if (!email) return { status: "invalid_email" };

  const { data: users } = yield* call("findUsers", (clerk) =>
    clerk.users.getUserList({ emailAddress: [email], limit: 10 }),
  );
  // Only an account that verified the address, as when claiming: Clerk's
  // filter also matches an address someone added without verifying it.
  const user = users.find((u) => verifiedEmails(u).includes(email));
  if (!user) {
    const pending = yield* listPendingMembers(organizationId);
    if (!pending.some((p) => p.email === email)) {
      yield* writePending(organizationId, {
        [email]: { addedAt: yield* Clock.currentTimeMillis },
      });
    }
    return { status: "pending", email };
  }

  const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || email;
  // They may have been left pending before their account existed, under
  // this address or another one of theirs; any left behind would let them
  // back in after the owner removed them.
  const verified = verifiedEmails(user);
  const pending = (yield* listPendingMembers(organizationId)).filter((p) =>
    verified.includes(p.email),
  );
  const result = yield* joinTakingPending(organizationId, user.id, pending);
  if (result === "limit_reached") return { status: "limit_reached" };
  return { status: result, name };
});

/** Takes `email` off the pending list (it never joins by signing in). */
export const removePendingMember = Effect.fn("Members.removePendingMember")(function* ({
  organizationId,
  email: input,
}: MemberEmail) {
  const email = normalizeEmail(input);
  if (!email) return;
  const pending = yield* listPendingMembers(organizationId);
  if (pending.some((p) => p.email === email)) {
    yield* writePending(organizationId, { [email]: null });
  }
});

/**
 * Makes `userId` a member of `organizationId` if one of their verified
 * addresses is pending there, and takes it off the list. Only verified
 * addresses count (Google's are), so nobody joins by typing someone else's.
 */
export const claimPendingMembership = Effect.fn("Members.claimPendingMembership")(function* (
  { organizationId, userId }: MemberAccount,
  currentUser?: ClerkUser,
) {
  const pending = yield* listPendingMembers(organizationId);
  if (pending.length === 0) return { joined: false };

  // The directory already read this user from Clerk in the same request.
  const user = currentUser?.id === userId
    ? currentUser
    : yield* call("getUser", (clerk) => clerk.users.getUser(userId));
  const verified = verifiedEmails(user);
  const matched = pending.filter((p) => verified.includes(p.email));
  if (matched.length === 0) return { joined: false };

  const result = yield* joinTakingPending(organizationId, userId, matched);
  return { joined: result !== "limit_reached" };
});

/**
 * Whether `userId` is in `organizationId`, after joining it if their address
 * was pending: what "Ya me agregaron" asks, answered by Clerk itself rather
 * than by the browser's cached list of memberships.
 */
export const checkMembership = Effect.fn("Members.checkMembership")(function* (
  { organizationId, userId }: MemberAccount,
  currentUser?: ClerkUser,
) {
  yield* claimPendingMembership({ organizationId, userId }, currentUser);
  const { data } = yield* call("listMemberships", (clerk) =>
    clerk.organizations.getOrganizationMembershipList({
      organizationId,
      userId: [userId],
      limit: 1,
    }),
  );
  return data.length ? { id: organizationId, name: data[0].organization.name } : null;
});

type Page<T> = { data: T[]; totalCount: number };
type Pagination = { limit: number; offset: number };
type Directory = MembersApi & {
  organizations: {
    getOrganizationList(params: Pagination): Promise<Page<{
      id: string;
      privateMetadata: Record<string, unknown> | undefined;
    }>>;
  };
  users: {
    getOrganizationMembershipList(params: Pagination & { userId: string }): Promise<Page<{
      organization: { id: string; name: string };
    }>>;
  };
};

async function* pages<T>(load: (params: Pagination) => Promise<Page<T>>) {
  let offset = 0;
  while (true) {
    const { data, totalCount } = await load({ limit: 100, offset });
    yield* data;
    offset += data.length;
    if (!data.length || offset >= totalCount) return;
  }
}

// Clerk stores pending addresses on organizations, before a user ID exists.
// Share only candidate IDs across requests to this worker. Never cache a
// membership decision or the rest of an organization's private metadata.
type PendingIndex = Map<string, string[]>;
let pendingIndex: { expires: number; value: Promise<PendingIndex> } | undefined;

async function loadPendingIndex(clerk: Directory) {
  const index: PendingIndex = new Map();
  for await (const { id, privateMetadata } of pages((page) =>
    clerk.organizations.getOrganizationList(page),
  )) {
    const pending = privateMetadata?.[PENDING_KEY];
    if (!pending || typeof pending !== "object") continue;
    for (const [email, entry] of Object.entries(pending)) {
      if (!entry || typeof entry !== "object") continue;
      const ids = index.get(email);
      if (ids) ids.push(id);
      else index.set(email, [id]);
    }
  }
  return index;
}

function pendingCandidates(clerk: Directory) {
  if (pendingIndex && Date.now() < pendingIndex.expires) return pendingIndex.value;
  // Share concurrent refreshes. A failed or partial scan must be retryable.
  const value = loadPendingIndex(clerk).catch((error) => {
    if (pendingIndex?.value === value) pendingIndex = undefined;
    throw error;
  });
  pendingIndex = { expires: Date.now() + 30_000, value };
  return value;
}

async function currentRestaurants(clerk: Directory, userId: string) {
  const restaurants = new Map<string, { id: string; name: string }>();
  for await (const { organization } of pages((page) =>
    clerk.users.getOrganizationMembershipList({ userId, ...page }),
  )) {
    const { id, name } = organization;
    restaurants.set(id, { id, name });
  }
  return restaurants;
}

async function pendingForUser(clerk: Directory, userId: string) {
  const user = await clerk.users.getUser(userId);
  const emails = verifiedEmails(user);
  const ids = new Set<string>();
  if (emails.length) {
    const index = await pendingCandidates(clerk);
    for (const email of emails) {
      for (const id of index.get(email) ?? []) ids.add(id);
    }
  }
  return { user, ids };
}

export async function restaurantsForUser(clerk: Directory, userId: string) {
  // Only the reads are independent. Don't change a membership if the
  // authoritative list failed, or discard that list on an invitation error.
  const [restaurants, pending] = await Promise.all([
    currentRestaurants(clerk, userId),
    pendingForUser(clerk, userId).catch((error) => {
      console.error("Could not check pending memberships:", error);
      return null;
    }),
  ]);
  if (!pending) return { restaurants: [...restaurants.values()], incomplete: true };
  let incomplete = false;
  // Recheck each team in Clerk, including removals since the index was built.
  for (const id of pending.ids) {
    try {
      const joined = await run(clerk, checkMembership({ organizationId: id, userId }, pending.user));
      if (joined) restaurants.set(id, joined);
    } catch (error) {
      incomplete = true;
      console.error("Could not claim a pending membership:", error);
    }
  }
  return { restaurants: [...restaurants.values()], incomplete };
}

/** A user's verified addresses, lowercased. Google's are verified. */
function verifiedEmails(user: ClerkUser): string[] {
  return user.emailAddresses
    .filter((e) => e.verification?.status === "verified")
    .map((e) => e.emailAddress.toLowerCase());
}

/**
 * Joins `userId`, taking their `pending` entries off the list first, never
 * after: a cleanup failing after the join would leave an address pending,
 * and once the owner removed them from the team they could come back just by
 * signing in again. A failure leaves them out instead, and the owner can add
 * them again. Over the members cap, the entries go back as they were, so
 * the owner still sees them and the next sign-in tries again once there is
 * room.
 */
const joinTakingPending = Effect.fn("Members.joinTakingPending")(function* (
  organizationId: string,
  userId: string,
  pending: PendingMember[],
) {
  if (pending.length > 0) {
    yield* writePending(organizationId, Object.fromEntries(pending.map((p) => [p.email, null])));
  }
  const result = yield* call("join", (clerk) =>
    clerk.organizations.createOrganizationMembership({
      organizationId,
      userId,
      role: "org:member",
    }),
  ).pipe(
    Effect.as("added" as const),
    Effect.catchTags({
      ClerkError: (error) => {
        switch (error.code) {
          case "already_a_member_in_organization":
            return Effect.succeed("already_member" as const);
          case "organization_membership_quota_exceeded":
            return Effect.succeed("limit_reached" as const);
          default:
            return Effect.fail(error);
        }
      },
    }),
  );
  if (result === "limit_reached" && pending.length > 0) {
    yield* writePending(
      organizationId,
      Object.fromEntries(pending.map((p) => [p.email, { addedAt: p.addedAt }])),
    );
  }
  return result;
});

/** The addresses waiting for their first sign-in, oldest first. */
export const listPendingMembers = Effect.fn("Members.listPendingMembers")(function* (
  organizationId: string,
) {
  const { privateMetadata } = yield* call("readPending", (clerk) =>
    clerk.organizations.getOrganization({ organizationId }),
  );
  const stored = privateMetadata?.[PENDING_KEY];
  if (typeof stored !== "object" || stored === null) return [];
  return Object.entries(stored)
    .flatMap(([email, entry]): PendingMember[] => {
      // A removed address may linger as `null` if the merge kept it.
      if (typeof entry !== "object" || entry === null) return [];
      const addedAt = (entry as { addedAt?: unknown }).addedAt;
      return [{ email, addedAt: typeof addedAt === "number" ? addedAt : 0 }];
    })
    .sort((a, b) => a.addedAt - b.addedAt);
});

/** Only touches what changes; Clerk deep-merges it into what is stored. */
function writePending(organizationId: string, changes: Record<string, { addedAt: number } | null>) {
  return call("writePending", async (clerk) => {
    await clerk.organizations.updateOrganizationMetadata(organizationId, {
      privateMetadata: { [PENDING_KEY]: changes },
    });
    // New invitations should be discoverable immediately on this worker.
    // Removals are checked live and don't require rebuilding the directory.
    if (Object.values(changes).some(Boolean)) pendingIndex = undefined;
  });
}

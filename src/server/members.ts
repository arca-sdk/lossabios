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
    getUserList(params: {
      emailAddress: string[];
      limit: number;
    }): Promise<{ data: ClerkUser[] }>;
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
    }): Promise<{ data: unknown[] }>;
  };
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
export async function addMemberByEmail(
  clerk: MembersApi,
  { organizationId, email: input }: { organizationId: string; email: string },
): Promise<AddMemberResult> {
  const email = normalizeEmail(input);
  if (!email) return { status: "invalid_email" };

  const { data: users } = await clerk.users.getUserList({
    emailAddress: [email],
    limit: 10,
  });
  // Only an account that verified the address, as when claiming: Clerk's
  // filter also matches an address someone added without verifying it.
  const user = users.find((u) => verifiedEmails(u).includes(email));
  if (!user) {
    const pending = await readPending(clerk, organizationId);
    if (!pending.some((p) => p.email === email)) {
      await writePending(clerk, organizationId, {
        [email]: { addedAt: Date.now() },
      });
    }
    return { status: "pending", email };
  }

  const name =
    [user.firstName, user.lastName].filter(Boolean).join(" ") || email;
  // They may have been left pending before their account existed, under
  // this address or another one of theirs; any left behind would let them
  // back in after the owner removed them.
  const verified = verifiedEmails(user);
  const pending = (await readPending(clerk, organizationId)).filter((p) =>
    verified.includes(p.email),
  );
  const result = await joinTakingPending(clerk, organizationId, user.id, pending);
  if (result === "limit_reached") return { status: "limit_reached" };
  return { status: result, name };
}

/** The addresses waiting for their first sign-in, oldest first. */
export async function listPendingMembers(
  clerk: MembersApi,
  organizationId: string,
): Promise<PendingMember[]> {
  return readPending(clerk, organizationId);
}

/** Takes `email` off the pending list (it never joins by signing in). */
export async function removePendingMember(
  clerk: MembersApi,
  { organizationId, email: input }: { organizationId: string; email: string },
): Promise<void> {
  const email = normalizeEmail(input);
  if (email) await forgetPending(clerk, organizationId, [email]);
}

/**
 * Makes `userId` a member of `organizationId` if one of their verified
 * addresses is pending there, and takes it off the list. Only verified
 * addresses count (Google's are), so nobody joins by typing someone else's.
 */
export async function claimPendingMembership(
  clerk: MembersApi,
  { organizationId, userId }: { organizationId: string; userId: string },
): Promise<{ joined: boolean }> {
  const pending = await readPending(clerk, organizationId);
  if (pending.length === 0) return { joined: false };

  const verified = verifiedEmails(await clerk.users.getUser(userId));
  const matched = pending.filter((p) => verified.includes(p.email));
  if (matched.length === 0) return { joined: false };

  const result = await joinTakingPending(clerk, organizationId, userId, matched);
  return { joined: result !== "limit_reached" };
}

/**
 * Whether `userId` is in `organizationId`, after joining it if their address
 * was pending: what "Ya me agregaron" asks, answered by Clerk itself rather
 * than by the browser's cached list of memberships.
 */
export async function checkMembership(
  clerk: MembersApi,
  { organizationId, userId }: { organizationId: string; userId: string },
): Promise<boolean> {
  if ((await claimPendingMembership(clerk, { organizationId, userId })).joined) {
    return true;
  }
  const { data } = await clerk.organizations.getOrganizationMembershipList({
    organizationId,
    userId: [userId],
    limit: 1,
  });
  return data.length > 0;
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
async function joinTakingPending(
  clerk: MembersApi,
  organizationId: string,
  userId: string,
  pending: PendingMember[],
) {
  if (pending.length > 0) {
    await writePending(
      clerk,
      organizationId,
      Object.fromEntries(pending.map((p) => [p.email, null])),
    );
  }
  const result = await join(clerk, organizationId, userId);
  if (result === "limit_reached" && pending.length > 0) {
    await writePending(
      clerk,
      organizationId,
      Object.fromEntries(pending.map((p) => [p.email, { addedAt: p.addedAt }])),
    );
  }
  return result;
}

async function join(
  clerk: MembersApi,
  organizationId: string,
  userId: string,
): Promise<"added" | "already_member" | "limit_reached"> {
  try {
    await clerk.organizations.createOrganizationMembership({
      organizationId,
      userId,
      role: "org:member",
    });
    return "added";
  } catch (error) {
    switch (clerkErrorCode(error)) {
      case "already_a_member_in_organization":
        return "already_member";
      case "organization_membership_quota_exceeded":
        return "limit_reached";
      default:
        throw error;
    }
  }
}

async function readPending(
  clerk: MembersApi,
  organizationId: string,
): Promise<PendingMember[]> {
  const { privateMetadata } = await clerk.organizations.getOrganization({
    organizationId,
  });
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
}

/** Only touches what changes; Clerk deep-merges it into what is stored. */
function writePending(
  clerk: MembersApi,
  organizationId: string,
  changes: Record<string, { addedAt: number } | null>,
) {
  return clerk.organizations.updateOrganizationMetadata(organizationId, {
    privateMetadata: { [PENDING_KEY]: changes },
  });
}

async function forgetPending(
  clerk: MembersApi,
  organizationId: string,
  emails: string[],
) {
  const pending = await readPending(clerk, organizationId);
  const stale = emails.filter((email) => pending.some((p) => p.email === email));
  if (stale.length === 0) return;
  await writePending(
    clerk,
    organizationId,
    Object.fromEntries(stale.map((email) => [email, null])),
  );
}

/** The code of a Clerk API error (`ClerkAPIResponseError.errors[0].code`). */
function clerkErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const errors = (error as { errors?: unknown }).errors;
  if (!Array.isArray(errors)) return undefined;
  const code = (errors[0] as { code?: unknown } | undefined)?.code;
  return typeof code === "string" ? code : undefined;
}

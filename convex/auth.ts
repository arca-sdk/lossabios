import type { QueryCtx } from "./_generated/server";

/** Convex exposes deployment env vars on `process.env`, without Node's types. */
declare const process: { env: Record<string, string | undefined> };

/**
 * The restaurant's Clerk organization: whose closures the public booking page
 * shows, and the only organization the admin accepts. Visitors aren't signed
 * in, so there is no token to take it from; it is set on each deployment
 * instead (the Clerk development and production instances give the
 * restaurant different ids):
 *
 *   npx convex env set RESTAURANT_ORG_ID org_...
 */
export function restaurantOrgId(): string | undefined {
  return process.env.RESTAURANT_ORG_ID || undefined;
}

/** The caller, as the verified JWT describes them. */
export interface OrgSession {
  /** Clerk organization id of the restaurant; the ownership key of every row. */
  orgId: string;
  /** Clerk user id of the staff member. */
  userId: string;
  /** Owners are Clerk's `admin`; whoever they invite is a `member`. */
  role: OrgRole;
}

export type OrgRole = "admin" | "member";

/** What queries, mutations and actions all have: the caller's token. */
type AuthCtx = Pick<QueryCtx, "auth">;

/**
 * The active organization of a token. Clerk's Convex integration sends the
 * session token itself, where the organization travels as `o: { id }`; a
 * `convex` JWT template (or a custom session claim) names it `org_id`
 * instead. Both are read so that moving between the two setups in the Clerk
 * dashboard does not lock the staff out.
 */
function activeOrg(
  identity: Record<string, unknown>,
): { orgId: string; role: OrgRole } | null {
  const o = identity["o"];
  const nested = typeof o === "object" && o !== null ? (o as Record<string, unknown>) : {};
  const orgId = nested["id"] ?? identity["org_id"];
  if (typeof orgId !== "string" || orgId.length === 0) return null;
  // `o.rol` drops the `org:` prefix that `org_role` carries.
  const role = nested["rol"] ?? identity["org_role"];
  return { orgId, role: role === "admin" || role === "org:admin" ? "admin" : "member" };
}

/**
 * The caller's restaurant, taken from the verified JWT. The site serves a
 * single restaurant, so a session in any other organization is refused (as
 * is every session on a deployment without `RESTAURANT_ORG_ID`).
 *
 * Ownership is always derived here and never accepted as a function argument:
 * an `orgId` parameter would let any authenticated client read or overwrite
 * another organization's rows.
 */
export async function requireOrg(ctx: AuthCtx): Promise<OrgSession> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new Error("No autenticado.");
  }
  const org = activeOrg(identity);
  if (!org) {
    throw new Error("Sin restaurante activo. Elegí tu restaurante para continuar.");
  }
  if (org.orgId !== restaurantOrgId()) {
    throw new Error("Esta cuenta no tiene acceso al restaurante.");
  }
  return { ...org, userId: identity.subject };
}

/** The Clerk organization id of the caller's restaurant. */
export async function requireOrgId(ctx: AuthCtx): Promise<string> {
  return (await requireOrg(ctx)).orgId;
}

/** Like requireOrgId, for what only an owner of the restaurant may change. */
export async function requireAdminOrgId(ctx: AuthCtx): Promise<string> {
  const session = await requireOrg(ctx);
  if (session.role !== "admin") {
    throw new Error("Solo un administrador del restaurante puede cambiar esto.");
  }
  return session.orgId;
}

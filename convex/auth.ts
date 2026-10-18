import type { QueryCtx } from "./_generated/server";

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
 * The caller's restaurant, taken from the verified JWT.
 *
 * Ownership is always derived here and never accepted as a function argument:
 * an `orgId` parameter would let any authenticated client read or overwrite
 * another organization's rows.
 */
export async function requireOrg(ctx: QueryCtx): Promise<OrgSession> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new Error("No autenticado.");
  }
  const org = activeOrg(identity);
  if (!org) {
    throw new Error("Sin restaurante activo. Elegí tu restaurante para continuar.");
  }
  return { ...org, userId: identity.subject };
}

/** The Clerk organization id of the caller's restaurant. */
export async function requireOrgId(ctx: QueryCtx): Promise<string> {
  return (await requireOrg(ctx)).orgId;
}

/** Like requireOrgId, for what only an owner of the restaurant may change. */
export async function requireAdminOrgId(ctx: QueryCtx): Promise<string> {
  const session = await requireOrg(ctx);
  if (session.role !== "admin") {
    throw new Error("Solo un administrador del restaurante puede cambiar esto.");
  }
  return session.orgId;
}

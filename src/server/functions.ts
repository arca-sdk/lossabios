import * as Effect from "effect/Effect";
import { createServerFn } from "@tanstack/react-start";
import { auth, clerkClient } from "@clerk/tanstack-react-start/server";
import { del } from "@vercel/blob";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { ConvexHttpClient } from "convex/browser";

import { api } from "../../convex/_generated/api";
import * as members from "./members";
import * as menuPhotos from "./menu-photos";

/**
 * The auth + membership state, read on the server so the admin's route
 * guards run before any SSR render of its pages (see
 * routes/admin._authed.tsx).
 */
export const getAuthState = createServerFn({ method: "GET" }).handler(
  async () => {
    const { userId, orgId, orgRole, getToken } = await auth();
    return {
      userId,
      orgId: orgId ?? null,
      isAdmin: orgRole === "org:admin",
      hasAccess: orgId
        ? (await authorizedClient(await getToken())) !== null
        : false,
    };
  },
);

/** An email address from the client; anything else counts as invalid. */
const emailInput = (input: { email: string }) => ({
  email: typeof input?.email === "string" ? input.email : "",
});

/**
 * Adds a staff member to the restaurant by the email of their Google account,
 * or leaves them pending until they first sign in (see ./members.ts).
 */
export const addMemberByEmail = createServerFn({ method: "POST" })
  .validator(emailInput)
  .handler(async ({ data }) => {
    const organizationId = await requireRestaurantAdmin();
    return members.run(
      clerkClient(),
      members.addMemberByEmail({ organizationId, email: data.email }),
    );
  });

/** The addresses the owner added that haven't signed in yet. */
export const listPendingMembers = createServerFn({ method: "GET" }).handler(
  async () => {
    const organizationId = await requireRestaurantAdmin();
    return members.run(
      clerkClient(),
      members.listPendingMembers(organizationId),
    );
  },
);

export const removePendingMember = createServerFn({ method: "POST" })
  .validator(emailInput)
  .handler(async ({ data }) => {
    const organizationId = await requireRestaurantAdmin();
    await members.run(
      clerkClient(),
      members.removePendingMember({ organizationId, email: data.email }),
    );
  });

/**
 * Joins the signed-in user to the restaurant if the owner added their
 * address before they had an account, then says whether they are in it: the
 * restaurant's organization id if so, for the browser to make it the
 * session's active one. Asked by /admin/business, where a session without an
 * organization lands.
 */
export const checkMembership = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ organizationId: string | null }> => {
    const { userId } = await auth();
    if (!userId) return { organizationId: null };
    const organizationId = await restaurantOrganization();
    if (!organizationId) return { organizationId: null };
    const isMember = await members.run(
      clerkClient(),
      members.checkMembership({ organizationId, userId }),
    );
    return { organizationId: isMember ? organizationId : null };
  },
);

/**
 * Where to upload one of the menu's flavor photos and the token that lets
 * the browser do it, or why it can't (see ./menu-photos.ts).
 */
export type MenuPhotoUpload =
  | { ok: true; pathname: string; token: string }
  | { ok: false; message: string };

export const menuPhotoUploadToken = createServerFn({ method: "POST" })
  .validator((input: { contentType: string }) => {
    if (!menuPhotos.isPhotoType(input?.contentType)) {
      throw new Error("Unsupported photo type.");
    }
    return { contentType: input.contentType };
  })
  .handler(async ({ data }): Promise<MenuPhotoUpload> => {
    if (!(await staffConvex())) {
      return { ok: false, message: "Tu sesión no puede cambiar el menú. Volvé a entrar." };
    }
    const readWriteToken = blobToken();
    if (!readWriteToken) {
      return { ok: false, message: "Subir fotos todavía no está configurado en este sitio." };
    }
    const pathname = menuPhotos.newPhotoPathname(process.env.VERCEL_ENV, data.contentType);
    const token = await generateClientTokenFromReadWriteToken({
      token: readWriteToken,
      pathname,
      allowedContentTypes: [data.contentType],
      maximumSizeInBytes: menuPhotos.MAX_PHOTO_BYTES,
      validUntil: Date.now() + menuPhotos.UPLOAD_TOKEN_TTL_MS,
      cacheControlMaxAge: menuPhotos.PHOTO_CACHE_SECONDS,
    });
    return { ok: true, pathname, token };
  });

/**
 * Deletes those of `urls` the saved menu doesn't show: the flavor photos a
 * save replaced or removed, and those uploaded for changes that were then
 * discarded (see `unusedPhotos`).
 */
export const deleteUnusedMenuPhotos = createServerFn({ method: "POST" })
  .validator((input: { urls: string[] }) => ({
    urls: menuPhotos.deletablePhotos(input?.urls, process.env.VERCEL_ENV),
  }))
  .handler(async ({ data }) => {
    const readWriteToken = blobToken();
    if (data.urls.length === 0 || !readWriteToken) return { deleted: 0 };
    const convex = await staffConvex();
    if (!convex) return { deleted: 0 };
    const saved = await convex.query(api.menu.forStaff, {});
    const unused = menuPhotos.unusedPhotos(data.urls, saved.content);
    if (unused.length === 0) return { deleted: 0 };
    return Effect.tryPromise(() => del(unused, { token: readWriteToken })).pipe(
      Effect.match({
        onSuccess: () => ({ deleted: unused.length }),
        onFailure: (error) => {
          // Left in the store, where a photo takes some 50 KB. The menu is right.
          console.error("[Menu photos not deleted]", unused, error.cause);
          return { deleted: 0 };
        },
      }),
      Effect.runPromise,
    );
  });

function blobToken(): string | undefined {
  return process.env.BLOB_READ_WRITE_TOKEN?.trim() || undefined;
}

/**
 * A Convex client acting as the signed-in staff member, the same as their
 * browser, or null when the session isn't the restaurant's (Convex decides,
 * as for every admin page). Every member edits the menu.
 */
async function staffConvex(): Promise<ConvexHttpClient | null> {
  const { userId, orgId, getToken } = await auth();
  if (!userId || !orgId) return null;
  return authorizedClient(await getToken());
}

/**
 * The organization of the caller's session, provided they are an owner
 * (`org:admin`) of the restaurant. Staff are always managed in it, never in
 * an organization named by the client.
 */
async function requireRestaurantAdmin(): Promise<string> {
  const { userId, orgId, orgRole, getToken } = await auth();
  if (
    !userId ||
    !orgId ||
    orgRole !== "org:admin" ||
    !(await authorizedClient(await getToken()))
  ) {
    throw new Error("Solo un administrador del restaurante puede hacer esto.");
  }
  return orgId;
}

/** `RESTAURANT_ORG_ID`, which only the Convex deployment holds. */
async function restaurantOrganization(): Promise<string | null> {
  const convex = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);
  return convex.query(api.access.restaurantOrganization, {});
}

/**
 * Asks Convex, which holds `RESTAURANT_ORG_ID`, whether the session's
 * organization is the restaurant. With Clerk's Convex integration the
 * session token is what Convex accepts, the same one ConvexProviderWithClerk
 * sends from the browser.
 */
async function authorizedClient(
  token: string | null,
): Promise<ConvexHttpClient | null> {
  if (!token) return null;
  // One client per request: `setAuth` binds it to this caller.
  const convex = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);
  convex.setAuth(token);
  return Effect.tryPromise(() => convex.query(api.access.canUseAdmin, {})).pipe(
    Effect.match({
      onSuccess: (allowed) => (allowed ? convex : null),
      onFailure: (error) => {
        // Deny access if Convex is unreachable or rejects the token. The
        // "no access" page and sign-out must still be reachable.
        console.error("Could not ask Convex for admin access:", error.cause);
        return null;
      },
    }),
    Effect.runPromise,
  );
}

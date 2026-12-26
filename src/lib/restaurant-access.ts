import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";

/** The same route context for the server check and the live staff subscription. */
export function restaurantAccess(access: FunctionReturnType<typeof api.access.adminAccess>) {
  return {
    isAdmin: access?.role === "admin",
    isPrimary: access?.isPrimary ?? false,
    site: access?.site ?? null,
    restaurantName: access?.name ?? null,
    address: access?.address ?? null,
    whatsappReady: access?.whatsappReady ?? false,
    hasAccess: !!access,
  };
}

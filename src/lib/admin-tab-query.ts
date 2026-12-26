import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReference } from "convex/server";
import { privateQueryOptions } from "./live-query";

/**
 * The admin shell keeps these subscriptions live across tabs. Convex keys
 * omit the signed-in user and restaurant, so drop them with the last reader.
 * React Query keeps the longest gcTime given by any reader of the same key.
 */
export function adminTabQuery<Query extends FunctionReference<"query">>(
  ...args: Parameters<typeof convexQuery<Query>>
) {
  return { ...convexQuery<Query>(...args), ...privateQueryOptions };
}

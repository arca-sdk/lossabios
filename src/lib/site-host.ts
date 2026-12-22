import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHost } from "@tanstack/react-start/server";
import { sharedHost } from "../../convex/lib/domains";

export function customHost(host: string) {
  const hostname = host.toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return sharedHost(hostname) ? undefined : hostname;
}

export const currentDomain = createIsomorphicFn()
  .server(() => {
    const host = getRequestHost();
    if (
      process.env.NODE_ENV === "development" &&
      process.env.DEV_PUBLIC_ORIGIN === `https://${host}`
    )
      return undefined;
    return customHost(host);
  })
  .client(() => customHost(window.location.hostname));

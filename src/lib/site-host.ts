import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHost } from "@tanstack/react-start/server";
import { sharedHost } from "../../convex/lib/domains";

export function customHost(host: string) {
  // Compare the full host before stripping the port, including on the client.
  if (import.meta.env.DEV && import.meta.env.DEV_PUBLIC_ORIGIN === `https://${host}`)
    return undefined;
  const hostname = host.toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return sharedHost(hostname) ? undefined : hostname;
}

export const currentDomain = createIsomorphicFn()
  .server(() => customHost(getRequestHost()))
  .client(() => customHost(window.location.host));

/** The original deployment, preview URLs and development hosts keep the shared routes. */
export function sharedHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return (
    host === "lossabios.com.ar" ||
    host === "www.lossabios.com.ar" ||
    host === "vercel.app" ||
    host.endsWith(".vercel.app") ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]"
  );
}

/** Only exact DNS hostnames. Internationalized domains use their ASCII (Punycode) form. */
export function restaurantDomain(value: string): string | null {
  const host = value.trim().toLowerCase().replace(/\.$/, "");
  const labels = host.split(".");
  if (
    sharedHost(host) ||
    host.length > 253 ||
    labels.length < 2 ||
    !/^[a-z]/.test(labels[labels.length - 1]) ||
    !labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    return null;
  return host;
}

export function sitePath(slug: string, domain?: string | null) {
  return domain ? `https://${domain}/` : `/r/${slug}`;
}

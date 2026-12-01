/**
 * Verifies the `YCloud-Signature: t=<unix seconds>,s=<hex>` header.
 * The signature is HMAC-SHA256(secret, `${t}.${raw body}`), hex encoded.
 * See https://docs.ycloud.com/en/api-reference/guides/api-fundamentals/implement-a-webhook-receiver.md
 *
 * Uses Web Crypto only, so it runs in Convex's default runtime and in Node.
 */
import { bytesToHex, encoder, hexToBytes, hmacKey } from "./hmac";

/** Reject events signed more than 5 minutes away from our clock (replays). */
const TOLERANCE_SECONDS = 300;

export async function verifyYCloudSignature(
  rawBody: Uint8Array,
  header: string | null,
  secret: string,
  nowMs: number,
): Promise<boolean> {
  if (!header || !secret) return false;

  const fields = header.split(",").map((part) => {
    const index = part.indexOf("=");
    return index === -1 ? ["", ""] : [part.slice(0, index).trim(), part.slice(index + 1).trim()];
  });
  const timestamps = fields.filter(([key]) => key === "t").map(([, v]) => v);
  const signatures = fields
    .filter(([key]) => key === "s")
    .map(([, v]) => v)
    .filter((v) => /^[a-fA-F0-9]{64}$/.test(v));

  if (timestamps.length !== 1 || !/^\d{1,12}$/.test(timestamps[0])) return false;
  const timestamp = timestamps[0];
  if (Math.abs(Math.floor(nowMs / 1000) - Number(timestamp)) > TOLERANCE_SECONDS) {
    return false;
  }

  const key = await hmacKey(secret, ["verify"]);
  const signed = concat(encoder.encode(`${timestamp}.`), rawBody);
  for (const signature of signatures) {
    // subtle.verify compares in constant time.
    if (await crypto.subtle.verify("HMAC", key, hexToBytes(signature), signed)) {
      return true;
    }
  }
  return false;
}

/** Builds a valid header; used by tests and to simulate webhooks locally. */
export async function signYCloudPayload(
  rawBody: Uint8Array,
  secret: string,
  timestampSeconds: number,
): Promise<string> {
  const key = await hmacKey(secret, ["sign"]);
  const signed = concat(encoder.encode(`${timestampSeconds}.`), rawBody);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, signed));
  return `t=${timestampSeconds},s=${bytesToHex(mac)}`;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

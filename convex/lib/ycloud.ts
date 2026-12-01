/**
 * Minimal YCloud REST client (https://docs.ycloud.com). Runs in Convex's
 * default runtime: only `fetch` and timers.
 */
import { RESTAURANT_WHATSAPP } from "../../src/lib/booking";
import {
  CONFIRMATION_TEMPLATE_LANGUAGE,
  CONFIRMATION_TEMPLATE_NAME,
  CONFIRMATION_WITH_NOTES_TEMPLATE_NAME,
} from "./confirmationTemplate";

/** Convex exposes deployment env vars on `process.env`, without Node's types. */
declare const process: { env: Record<string, string | undefined> };

export type YCloudConfig = {
  apiKey: string;
  baseUrl: string;
  /** Sender: the restaurant's WhatsApp number connected to YCloud, E.164. */
  from: string;
  templateName: string;
  /** Template for bookings with notes; it has a fifth variable. */
  notesTemplateName: string;
  templateLanguage: string;
};

/** Reads the Convex environment; null when YCLOUD_API_KEY is not set. */
export function readYCloudConfig(
  env: Record<string, string | undefined> = process.env,
): YCloudConfig | null {
  const apiKey = env.YCLOUD_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    baseUrl: (env.YCLOUD_API_BASE_URL?.trim() || "https://api.ycloud.com/v2").replace(/\/+$/, ""),
    from: env.WHATSAPP_FROM?.trim() || `+${RESTAURANT_WHATSAPP}`,
    templateName: env.YCLOUD_TEMPLATE_NAME?.trim() || CONFIRMATION_TEMPLATE_NAME,
    notesTemplateName:
      env.YCLOUD_NOTES_TEMPLATE_NAME?.trim() || CONFIRMATION_WITH_NOTES_TEMPLATE_NAME,
    templateLanguage: env.YCLOUD_TEMPLATE_LANGUAGE?.trim() || CONFIRMATION_TEMPLATE_LANGUAGE,
  };
}

/**
 * Whether this deployment sends messages, and with what. Every message is
 * paid, so a local dev deployment only sends with `WHATSAPP_SEND=on`; any
 * other sends unless `WHATSAPP_SEND=off`. Without `YCLOUD_API_KEY` none can.
 *
 * Only sending is switched: setting up templates and webhooks
 * (`ycloudSetup.ts`) reads the key with `readYCloudConfig`.
 */
export function readSending(
  env: Record<string, string | undefined> = process.env,
): { kind: "on"; config: YCloudConfig } | { kind: "off"; reason: string } {
  const setting = env.WHATSAPP_SEND?.trim().toLowerCase();
  if (setting === "off") return { kind: "off", reason: "WHATSAPP_SEND is off" };
  if (setting !== "on" && isLocalDeployment(env.CONVEX_CLOUD_URL)) {
    return {
      kind: "off",
      reason: "local dev deployments don't send WhatsApp (set WHATSAPP_SEND=on to send)",
    };
  }
  const config = readYCloudConfig(env);
  return config ? { kind: "on", config } : { kind: "off", reason: "YCLOUD_API_KEY is not set" };
}

/** `convex dev`'s local backend serves `CONVEX_CLOUD_URL` from this machine. */
function isLocalDeployment(cloudUrl: string | undefined): boolean {
  try {
    return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(cloudUrl ?? "").hostname);
  } catch {
    return false;
  }
}

export type YCloudResponse =
  | { kind: "ok"; status: number; body: any }
  /** A 2xx whose body broke off or stalled: YCloud acted, but its answer is lost. */
  | { kind: "unreadable"; status: number; message: string }
  | { kind: "error"; status: number; message: string; retryable: boolean }
  | { kind: "network"; message: string; retryable: true };

const TIMEOUT_MS = 15_000;

export async function ycloudRequest(
  config: YCloudConfig,
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: unknown,
): Promise<YCloudResponse> {
  // The timeout covers the body too: the connection can stall or break after
  // the headers.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  let text: string;
  try {
    try {
      response = await fetch(`${config.baseUrl}${path}`, {
        method,
        headers: {
          "X-API-Key": config.apiKey,
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      return {
        kind: "network",
        message: `YCloud ${method} ${path} did not answer: ${errorMessage(error)}`,
        retryable: true,
      };
    }
    try {
      text = await response.text();
    } catch (error) {
      if (response.ok) {
        return {
          kind: "unreadable",
          status: response.status,
          message: `YCloud ${method} ${path} → HTTP ${response.status}, but the response body broke off: ${errorMessage(error)}`,
        };
      }
      // An error status is known without its body; it alone decides the retry.
      text = `(the response body broke off: ${errorMessage(error)})`;
    }
  } finally {
    clearTimeout(timer);
  }

  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Non-JSON body (e.g. a proxy error page); keep the text for the message.
  }
  if (response.ok) return { kind: "ok", status: response.status, body: json };

  const apiError = json?.error;
  // YCloud often repeats Meta's message in both fields; show it once.
  const detail =
    [...new Set([apiError?.code, apiError?.message, apiError?.whatsappApiError?.message])]
      .filter(Boolean)
      .join(" · ") || text.slice(0, 300);
  return {
    kind: "error",
    status: response.status,
    message: `YCloud ${method} ${path} → HTTP ${response.status}: ${detail}`,
    retryable: response.status === 429 || response.status >= 500,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Sends a template message through YCloud's direct endpoint: YCloud submits
 * it to WhatsApp during the request, so Meta's verdict (or its error) comes
 * back in the response instead of only through a later webhook. It still
 * runs in a background action, so customers never wait for it.
 *
 * YCloud's queued endpoint (`POST /whatsapp/messages`) suits bulk sends:
 * it absorbs bursts and applies unsubscribe/block lists. Neither endpoint
 * confirms delivery; that arrives through the `whatsapp.message.updated`
 * webhook. `externalId` lets those webhooks find the booking or order.
 */
export async function sendTemplateMessage(
  config: YCloudConfig,
  message: {
    to: string;
    externalId: string;
    templateName: string;
    parameters: string[];
    /**
     * Ends the link of the template's URL button: a booking's cancel token
     * ("Cancelar reserva"), or an order's token ("Ver pedido").
     */
    buttonParameter: string;
  },
): Promise<Exclude<YCloudResponse, { kind: "unreadable" }>> {
  const result = await ycloudRequest(config, "POST", "/whatsapp/messages/sendDirectly", {
    from: config.from,
    to: message.to,
    type: "template",
    externalId: message.externalId,
    template: {
      name: message.templateName,
      language: { code: config.templateLanguage },
      components: [
        {
          type: "body",
          parameters: message.parameters.map((text) => ({ type: "text", text })),
        },
        {
          type: "button",
          sub_type: "url",
          index: 0,
          parameters: [{ type: "text", text: message.buttonParameter }],
        },
      ],
    },
  });
  // The 2xx means YCloud took the message; retrying would send it twice. Its
  // webhooks still find the booking by externalId.
  return result.kind === "unreadable" ? { kind: "ok", status: result.status, body: null } : result;
}

/** Error summary from a YCloud message object (status `failed`). */
export function describeMessageError(message: any): string | undefined {
  if (!message || typeof message !== "object") return undefined;
  const parts = [message.errorCode, message.errorMessage, message.whatsappApiError?.message].filter(
    Boolean,
  );
  return parts.length ? parts.join(" · ") : undefined;
}

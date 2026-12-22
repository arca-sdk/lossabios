/**
 * Minimal YCloud REST client (https://docs.ycloud.com). Runs in Convex's
 * default runtime: only `fetch` and timers.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpClient from "./httpClient";
import { RESTAURANT_WHATSAPP } from "../../src/lib/booking";
import {
  CONFIRMATION_TEMPLATE_LANGUAGE,
  CONFIRMATION_TEMPLATE_NAME,
  CONFIRMATION_WITH_NOTES_TEMPLATE_NAME,
} from "./confirmationTemplate";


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

/** Builds a sender from explicit settings; null when YCLOUD_API_KEY is not set. */
export function readYCloudConfig(
  env: Record<string, string | undefined>,
): YCloudConfig | null {
  const apiKey = env.YCLOUD_API_KEY?.trim();
  if (!apiKey) return null;
  return { apiKey, ...senderSettings(env) };
}

export function senderSettings(env: Record<string, string | undefined>): Omit<YCloudConfig, "apiKey"> {
  return {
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
  env: Record<string, string | undefined>,
): { kind: "on"; config: YCloudConfig } | { kind: "off"; reason: string } {
  const paused = sendingPaused(env);
  if (paused) return paused;
  const config = readYCloudConfig(env);
  return config ? { kind: "on", config } : { kind: "off", reason: "YCLOUD_API_KEY is not set" };
}

export function sendingPaused(env: Record<string, string | undefined>): { kind: "off"; reason: string } | undefined {
  const setting = env.WHATSAPP_SEND?.trim().toLowerCase();
  if (setting === "off") return { kind: "off", reason: "WHATSAPP_SEND is off" };
  if (setting !== "on" && isLocalDeployment(env.CONVEX_CLOUD_URL)) {
    return {
      kind: "off",
      reason: "local dev deployments don't send WhatsApp (set WHATSAPP_SEND=on to send)",
    };
  }
}

/** `convex dev`'s local backend serves `CONVEX_CLOUD_URL` from this machine. */
function isLocalDeployment(cloudUrl: string | undefined): boolean {
  try {
    return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(cloudUrl ?? "").hostname);
  } catch {
    return false;
  }
}

// A malformed optional detail must not hide a valid message id and status.
function optionalField<S extends Schema.ConstraintDecoder<unknown>>(schema: S) {
  return Schema.optional(Schema.catchDecoding<S>(() => Effect.succeed(Option.none()))(schema));
}

const optionalText = optionalField(Schema.String);
const whatsappApiError = optionalField(Schema.Struct({ message: optionalText }));
const errorFields = {
  errorCode: optionalField(Schema.Union([Schema.String, Schema.Number])),
  errorMessage: optionalText,
  whatsappApiError,
};
const Message = Schema.Struct({ id: optionalText, status: optionalText, ...errorFields });
export const decodeMessageUpdate = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literal("whatsapp.message.updated"),
    whatsappMessage: Schema.Struct({
      id: Schema.String,
      status: Schema.String,
      externalId: optionalText,
      ...errorFields,
    }),
  }),
);

const decodeFailure = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      error: Schema.Struct({
        code: errorFields.errorCode,
        message: optionalText,
        whatsappApiError,
      }),
    }),
  ),
);

type YCloudFailure =
  | { kind: "unreadable"; status: number; message: string }
  | { kind: "error"; status: number; message: string; retryable: boolean }
  | { kind: "network"; message: string; retryable: true };

function rejected(operation: string, status: number, text: string) {
  const error = Option.getOrUndefined(decodeFailure(text))?.error;
  // YCloud often repeats Meta's message in both fields; show it once.
  const detail =
    [...new Set([error?.code, error?.message, error?.whatsappApiError?.message])]
      .filter(Boolean)
      .join(" · ") || text.slice(0, 300);
  return {
    kind: "error" as const,
    status,
    message: `${operation} → HTTP ${status}: ${detail}`,
    retryable: status === 429 || status >= 500,
  };
}

export function ycloudRequest<S extends Schema.ConstraintDecoder<unknown>>(
  config: YCloudConfig,
  method: "GET" | "POST" | "PATCH",
  path: string,
  schema: S,
  body?: unknown,
): Effect.Effect<{ status: number; body: S["Type"] }, YCloudFailure> {
  const operation = `YCloud ${method} ${path}`;
  const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(schema));
  return Effect.gen(function* () {
    const { status, ok, text } = yield* HttpClient.request(`${config.baseUrl}${path}`, {
      method,
      headers: {
        "X-API-Key": config.apiKey,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).pipe(
      Effect.mapError((error): YCloudFailure => {
        const reason = HttpClient.errorMessage(error.cause);
        if (error._tag === "RequestError") {
          return {
            kind: "network",
            message: `${operation} did not answer: ${reason}`,
            retryable: true,
          };
        }
        const { status } = error;
        // Without an error body the status alone still decides the retry.
        if (status < 200 || status >= 300) {
          return rejected(operation, status, `(the response body broke off: ${reason})`);
        }
        return {
          kind: "unreadable",
          status,
          message: `${operation} → HTTP ${status}, but the response body broke off: ${reason}`,
        };
      }),
    );
    if (!ok) return yield* Effect.fail(rejected(operation, status, text));
    const value = yield* decode(text).pipe(
      Effect.mapError(() => ({
        kind: "unreadable" as const,
        status,
        message: `${operation} → HTTP ${status}, but the response body was invalid`,
      })),
    );
    return { status, body: value };
  });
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
export function sendTemplateMessage(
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
) {
  return ycloudRequest(config, "POST", "/whatsapp/messages/sendDirectly", Message, {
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
  }).pipe(
    Effect.match({
      onSuccess: ({ status, body }) => ({ kind: "ok" as const, status, body }),
      // The 2xx means YCloud took the message; retrying would send it twice.
      // Webhooks still find the booking or order by externalId.
      onFailure: (error) =>
        error.kind === "unreadable"
          ? { kind: "ok" as const, status: error.status, body: null }
          : error,
    }),
  );
}

/** Error summary from a YCloud message object (status `failed`). */
export function describeMessageError(message: typeof Message.Type | null): string | undefined {
  if (!message) return undefined;
  const parts = [message.errorCode, message.errorMessage, message.whatsappApiError?.message].filter(
    Boolean,
  );
  return parts.length ? parts.join(" · ") : undefined;
}

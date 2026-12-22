import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import {
  CANCEL_BUTTON_TEXT,
  CANCEL_BUTTON_URL,
  CONFIRMATION_TEMPLATE_BODY,
  CONFIRMATION_TEMPLATE_COMPONENTS,
  CONFIRMATION_TEMPLATE_HEADER,
  CONFIRMATION_WITH_NOTES_TEMPLATE_BODY,
  CONFIRMATION_WITH_NOTES_TEMPLATE_COMPONENTS,
} from "./lib/confirmationTemplate";
import {
  ORDER_BUTTON_TEXT,
  ORDER_BUTTON_URL,
  ORDER_TEMPLATES,
  orderTemplateComponents,
} from "./lib/orderTemplates";
import { internal } from "./_generated/api";
import { originalYCloud, webhookSecret } from "./lib/restaurantConfig";
import { ycloudRequest, type YCloudConfig } from "./lib/ycloud";

/** Convex exposes deployment env vars on `process.env`, without Node's types. */
declare const process: { env: Record<string, string | undefined> };

const WEBHOOK_PATH = "/webhooks/ycloud";
const WEBHOOK_EVENTS = ["whatsapp.message.updated"];

// Require an actual list before deciding to create a missing resource.
// Schema decoding also drops unrelated fields, including endpoint secrets.
const optionalText = Schema.optional(Schema.NullOr(Schema.String));
const Numbers = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      phoneNumber: Schema.String,
      wabaId: Schema.String,
      status: optionalText,
      qualityRating: optionalText,
      messagingLimit: Schema.optional(Schema.Unknown),
    }),
  ),
});
const Button = Schema.Struct({ type: Schema.String, text: optionalText, url: optionalText });
const Component = Schema.Struct({
  type: Schema.String,
  text: optionalText,
  buttons: Schema.optional(Schema.Array(Button)),
});
const Template = Schema.Struct({
  name: Schema.String,
  language: Schema.String,
  category: optionalText,
  status: Schema.String,
  reason: optionalText,
  components: Schema.optional(Schema.Array(Component)),
});
const Templates = Schema.Struct({ items: Schema.Array(Template) });
const Endpoint = Schema.Struct({
  url: Schema.String,
  status: Schema.String,
  enabledEvents: Schema.optional(Schema.Array(Schema.String)),
});
const Endpoints = Schema.Struct({ items: Schema.Array(Endpoint) });

/**
 * One-time YCloud setup, safe to re-run (it only creates what is missing):
 *
 *   npx convex run ycloudSetup:run            # dev deployment
 *   npx convex run ycloudSetup:run --prod     # production
 *
 * 1. Finds the restaurant number (WHATSAPP_FROM) in the YCloud account.
 * 2. Submits each template to Meta, or reports its review status: the
 *    booking confirmation and the Christmas orders' confirmation, each
 *    without and with notes. A rejected template whose
 *    text differs from the code is edited, which resubmits it for review.
 * 3. Registers this deployment's webhook URL and reports missing settings.
 *
 * Reads the original restaurant’s saved configuration.
 */
export const run = internalAction({
  args: {
    skipWebhook: v.optional(v.boolean()),
    /** Public base URL for the webhook when it differs from CONVEX_SITE_URL. */
    webhookBaseUrl: v.optional(v.string()),
  },
  handler: async (ctx, args):Promise<Record<string, unknown>> => {
    const orgId = await ctx.runQuery(internal.integrations.primary, {});
    const config = orgId && await originalYCloud(ctx, orgId);
    if (!config) throw new Error("Configure YCloud in Integraciones first.");
    return Effect.runPromise(setup(config, !!(await webhookSecret(ctx, orgId, "whatsapp")), args));
  },
});

function setup(config: YCloudConfig, hasSecret: boolean, {
  skipWebhook,
  webhookBaseUrl,
}: {
  skipWebhook?: boolean;
  webhookBaseUrl?: string;
}) {
  return Effect.gen(function* () {
    const report: Record<string, unknown> = {};
    const nextSteps: string[] = [];

    // 1. Sender number -------------------------------------------------------
    const numbers = yield* call(config, "GET", "/whatsapp/phoneNumbers?limit=100", Numbers);
    const sender = numbers.items.find((n) => n.phoneNumber === config.from);
    if (!sender) {
      const available = numbers.items.map((n) => n.phoneNumber);
      return yield* Effect.fail(
        new Error(
          `${config.from} is not connected to this YCloud account. Connected numbers: ${available.join(", ") || "none"}. Finish the WhatsApp Business App Coexistence onboarding, or set WHATSAPP_FROM.`,
        ),
      );
    }
    report.sender = {
      phoneNumber: sender.phoneNumber,
      wabaId: sender.wabaId,
      status: sender.status,
      qualityRating: sender.qualityRating,
      messagingLimit: sender.messagingLimit,
    };

    // 2. Templates -----------------------------------------------------------
    const bookingTemplate = {
      header: CONFIRMATION_TEMPLATE_HEADER,
      button: { text: CANCEL_BUTTON_TEXT, url: CANCEL_BUTTON_URL },
      source: "convex/lib/confirmationTemplate.ts",
      renameHint:
        "submit a new name and save it in Integraciones",
    };
    const templates: WantedTemplate[] = [
      {
        ...bookingTemplate,
        name: config.templateName,
        body: CONFIRMATION_TEMPLATE_BODY,
        components: CONFIRMATION_TEMPLATE_COMPONENTS,
      },
      {
        ...bookingTemplate,
        name: config.notesTemplateName,
        body: CONFIRMATION_WITH_NOTES_TEMPLATE_BODY,
        components: CONFIRMATION_WITH_NOTES_TEMPLATE_COMPONENTS,
      },
      ...ORDER_TEMPLATES.map((template) => ({
        name: template.name,
        header: template.header,
        body: template.body,
        components: orderTemplateComponents(template),
        button: { text: ORDER_BUTTON_TEXT, url: ORDER_BUTTON_URL },
        source: "convex/lib/orderTemplates.ts",
        renameHint: "submit it under a new name (NAME in that file)",
      })),
    ];
    const templateReports: unknown[] = [];
    for (const wanted of templates) {
      const query = new URLSearchParams({
        "filter.wabaId": sender.wabaId,
        "filter.name": wanted.name,
        "filter.language": config.templateLanguage,
        limit: "10",
      });
      const found = yield* call(config, "GET", `/whatsapp/templates?${query}`, Templates);
      let template = found.items.find(
        (t) => t.name === wanted.name && t.language === config.templateLanguage,
      );
      let action: "created" | "resubmitted" | undefined;
      if (!template) {
        template = yield* call(config, "POST", "/whatsapp/templates", Template, {
          wabaId: sender.wabaId,
          name: wanted.name,
          language: config.templateLanguage,
          category: "UTILITY",
          components: wanted.components,
        });
        action = "created";
      } else if (!matchesCode(template, wanted)) {
        if (template.status === "REJECTED") {
          // Editing replaces the whole template and sends it back to review.
          const path = `/whatsapp/templates/${encodeURIComponent(sender.wabaId)}/${encodeURIComponent(wanted.name)}/${encodeURIComponent(config.templateLanguage)}`;
          template = yield* call(config, "PATCH", path, Template, {
            components: wanted.components,
          });
          action = "resubmitted";
        } else {
          nextSteps.push(
            `The ${template.status} template ${wanted.name} differs from ${wanted.source}. Sends only need the same variables (${variablesOf(wanted.body)}) and the "${wanted.button.text}" link button; submit the new version under a new name to change it.`,
          );
        }
      }
      templateReports.push({
        name: template.name,
        language: template.language,
        category: template.category,
        status: template.status,
        reason: template.reason,
        ...(action ? { action } : {}),
      });
      if (template.status !== "APPROVED") {
        nextSteps.push(
          template.status === "REJECTED"
            ? `Meta rejected the template ${wanted.name} (${template.reason ?? "no reason given"}). Change the text in ${wanted.source} and re-run this command, or ${wanted.renameHint}.`
            : `The template ${wanted.name} is ${template.status}. Its messages fail until Meta approves it; re-run this command to check.`,
        );
      }
      if (template.category && template.category !== "UTILITY") {
        nextSteps.push(
          `Meta filed the template ${wanted.name} as ${template.category}, not UTILITY, so each of its messages costs the ${template.category.toLowerCase()} rate.`,
        );
      }
    }
    report.templates = templateReports;

    // 3. Webhook -------------------------------------------------------------
    const siteUrl = (webhookBaseUrl ?? process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "");
    if (skipWebhook) {
      report.webhook = "skipped";
    } else if (!/^https:\/\//.test(siteUrl)) {
      report.webhook = `skipped: ${siteUrl || "this deployment"} is not publicly reachable, so YCloud cannot call it. Run this on a cloud deployment.`;
    } else {
      const url = `${siteUrl}${WEBHOOK_PATH}`;
      const endpoints = yield* call(config, "GET", "/webhookEndpoints?limit=100", Endpoints);
      let endpoint = endpoints.items.find((e) => e.url === url);
      if (!endpoint) {
        endpoint = yield* call(config, "POST", "/webhookEndpoints", Endpoint, {
          url,
          enabledEvents: WEBHOOK_EVENTS,
          description: "Los Sabios: estado de las confirmaciones de reservas y pedidos",
          status: "active",
        });
        report.webhookCreated = true;
      }
      report.webhook = { url: endpoint.url, status: endpoint.status };
      const missingEvents = WEBHOOK_EVENTS.filter(
        (e) => !(endpoint.enabledEvents ?? []).includes(e),
      );
      if (missingEvents.length) {
        nextSteps.push(`Enable ${missingEvents.join(", ")} on the YCloud webhook ${url}.`);
      }
      // Never echo YCloud's `endpoint.secret`: this output stays in the
      // dashboard's run history, and the secret lets anyone forge webhooks.
      if (!hasSecret) {
        nextSteps.push(
          "Copy the webhook signing secret from YCloud → Developers → Webhooks and save it in Integraciones.",
        );
      }
    }

    return { ...report, nextSteps: nextSteps.length ? nextSteps : ["All set."] };
  });
}

function call<S extends Schema.ConstraintDecoder<unknown>>(
  config: YCloudConfig,
  method: "GET" | "POST" | "PATCH",
  path: string,
  schema: S,
  body?: unknown,
) {
  return ycloudRequest(config, method, path, schema, body).pipe(
    Effect.map((response) => response.body),
    Effect.mapError((failure) => new Error(failure.message)),
  );
}

/** "{{1}}-{{4}}" for a body with four variables. */
function variablesOf(body: string): string {
  const count = body.match(/\{\{\d+\}\}/g)?.length ?? 0;
  return `{{1}}-{{${count}}}`;
}

/** A template as the code has it (`confirmationTemplate.ts`, `orderTemplates.ts`). */
type WantedTemplate = {
  name: string;
  header: string;
  body: string;
  components: unknown[];
  button: { text: string; url: string };
  /** Where its text lives, for the messages. */
  source: string;
  /** How to replace it once approved, for the messages. */
  renameHint: string;
};

/** True when YCloud's copy of the template has the same header, body and button. */
function matchesCode(template: typeof Template.Type, wanted: WantedTemplate): boolean {
  const components = template.components ?? [];
  const component = (type: string) => components.find((c) => String(c.type).toUpperCase() === type);
  const button = component("BUTTONS")?.buttons?.[0];
  return (
    component("HEADER")?.text === wanted.header &&
    component("BODY")?.text === wanted.body &&
    String(button?.type).toUpperCase() === "URL" &&
    button?.text === wanted.button.text &&
    button?.url === wanted.button.url
  );
}

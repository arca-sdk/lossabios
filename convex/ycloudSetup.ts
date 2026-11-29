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
import { readYCloudConfig, ycloudRequest, type YCloudConfig } from "./lib/ycloud";

/** Convex exposes deployment env vars on `process.env`, without Node's types. */
declare const process: { env: Record<string, string | undefined> };

const WEBHOOK_PATH = "/webhooks/ycloud";
const WEBHOOK_EVENTS = ["whatsapp.message.updated"];

/**
 * One-time YCloud setup, safe to re-run (it only creates what is missing):
 *
 *   npx convex run ycloudSetup:run            # dev deployment
 *   npx convex run ycloudSetup:run --prod     # production
 *
 * 1. Finds the restaurant number (WHATSAPP_FROM) in the YCloud account.
 * 2. Submits each template to Meta, or reports its review status: the
 *    booking confirmations and the Christmas orders' "received" and
 *    "confirmed", each without and with notes. A rejected template whose
 *    text differs from the code is edited, which resubmits it for review.
 * 3. Registers this deployment's webhook URL and returns the command that
 *    stores its signing secret.
 *
 * Needs YCLOUD_API_KEY set on the deployment first.
 */
export const run = internalAction({
  args: {
    skipWebhook: v.optional(v.boolean()),
    /** Public base URL for the webhook when it differs from CONVEX_SITE_URL. */
    webhookBaseUrl: v.optional(v.string()),
  },
  handler: async (_ctx, { skipWebhook, webhookBaseUrl }) => {
    const config = readYCloudConfig();
    if (!config) {
      throw new Error(
        "YCLOUD_API_KEY is not set. Run: npx convex env set YCLOUD_API_KEY <key> (add --prod for production)",
      );
    }
    const report: Record<string, unknown> = {};
    const nextSteps: string[] = [];

    // 1. Sender number -------------------------------------------------------
    const numbers = await call(config, "GET", "/whatsapp/phoneNumbers?limit=100");
    const sender = (numbers.items ?? []).find((n: any) => n.phoneNumber === config.from);
    if (!sender) {
      const available = (numbers.items ?? []).map((n: any) => n.phoneNumber);
      throw new Error(
        `${config.from} is not connected to this YCloud account. Connected numbers: ${available.join(", ") || "none"}. Finish the WhatsApp Business App Coexistence onboarding, or set WHATSAPP_FROM.`,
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
        "submit a new name and point the deployment at it (YCLOUD_TEMPLATE_NAME or YCLOUD_NOTES_TEMPLATE_NAME)",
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
        renameHint: "submit it under a new name (NAMES in that file)",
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
      const found = await call(config, "GET", `/whatsapp/templates?${query}`);
      let template = (found.items ?? []).find(
        (t: any) => t.name === wanted.name && t.language === config.templateLanguage,
      );
      let action: "created" | "resubmitted" | undefined;
      if (!template) {
        template = await call(config, "POST", "/whatsapp/templates", {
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
          template = await call(config, "PATCH", path, { components: wanted.components });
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
      const endpoints = await call(config, "GET", "/webhookEndpoints?limit=100");
      let endpoint = (endpoints.items ?? []).find((e: any) => e.url === url);
      if (!endpoint) {
        endpoint = await call(config, "POST", "/webhookEndpoints", {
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
      if (!process.env.YCLOUD_WEBHOOK_SECRET) {
        nextSteps.push(
          "Copy the webhook signing secret from YCloud → Developers → Webhooks and run: npx convex env set YCLOUD_WEBHOOK_SECRET <secret>  (add --prod for production)",
        );
      }
    }

    return { ...report, nextSteps: nextSteps.length ? nextSteps : ["All set."] };
  },
});

async function call(
  config: YCloudConfig,
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: unknown,
): Promise<any> {
  const result = await ycloudRequest(config, method, path, body);
  // "unreadable" fails too: read as an empty list, it would make the setup
  // create the template or webhook again.
  if (result.kind !== "ok") throw new Error(result.message);
  return result.body ?? {};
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
function matchesCode(template: any, wanted: WantedTemplate): boolean {
  const components: any[] = template.components ?? [];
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

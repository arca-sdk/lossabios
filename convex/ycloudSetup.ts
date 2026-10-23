import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import {
  CONFIRMATION_TEMPLATE_BODY,
  CONFIRMATION_TEMPLATE_COMPONENTS,
  CONFIRMATION_TEMPLATE_HEADER,
} from "./lib/confirmationTemplate";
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
 * 2. Submits the confirmation template to Meta, or reports its review status.
 *    A rejected template whose text differs from the code is edited, which
 *    resubmits it for review.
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

    // 2. Template ------------------------------------------------------------
    const query = new URLSearchParams({
      "filter.wabaId": sender.wabaId,
      "filter.name": config.templateName,
      "filter.language": config.templateLanguage,
      limit: "10",
    });
    const templates = await call(config, "GET", `/whatsapp/templates?${query}`);
    let template = (templates.items ?? []).find(
      (t: any) => t.name === config.templateName && t.language === config.templateLanguage,
    );
    if (!template) {
      template = await call(config, "POST", "/whatsapp/templates", {
        wabaId: sender.wabaId,
        name: config.templateName,
        language: config.templateLanguage,
        category: "UTILITY",
        components: CONFIRMATION_TEMPLATE_COMPONENTS,
      });
      report.templateCreated = true;
    } else if (!matchesCode(template)) {
      if (template.status === "REJECTED") {
        // Editing replaces the whole template and sends it back to review.
        const path = `/whatsapp/templates/${encodeURIComponent(sender.wabaId)}/${encodeURIComponent(config.templateName)}/${encodeURIComponent(config.templateLanguage)}`;
        template = await call(config, "PATCH", path, {
          components: CONFIRMATION_TEMPLATE_COMPONENTS,
        });
        report.templateResubmitted = true;
      } else {
        nextSteps.push(
          `The ${template.status} template's text differs from convex/lib/confirmationTemplate.ts. Sends only need the same variables ({{1}}-{{4}}); submit the new text under a new name to change it.`,
        );
      }
    }
    report.template = {
      name: template.name,
      language: template.language,
      category: template.category,
      status: template.status,
      reason: template.reason,
    };
    if (template.status !== "APPROVED") {
      nextSteps.push(
        template.status === "REJECTED"
          ? `Meta rejected the template (${template.reason ?? "no reason given"}). Change the text in convex/lib/confirmationTemplate.ts and re-run this command, or submit a new name and set YCLOUD_TEMPLATE_NAME.`
          : `Template status is ${template.status}. Messages fail until Meta approves it; re-run this command to check.`,
      );
    }
    if (template.category && template.category !== "UTILITY") {
      nextSteps.push(
        `Meta filed the template as ${template.category}, not UTILITY, so each confirmation costs the ${template.category.toLowerCase()} rate.`,
      );
    }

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
          description: "Los Sabios: estado de las confirmaciones de reserva",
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

/** True when YCloud's copy of the template has the same header and body. */
function matchesCode(template: any): boolean {
  const components: any[] = template.components ?? [];
  const text = (type: string) =>
    components.find((c) => String(c.type).toUpperCase() === type)?.text ?? null;
  return (
    text("HEADER") === CONFIRMATION_TEMPLATE_HEADER && text("BODY") === CONFIRMATION_TEMPLATE_BODY
  );
}

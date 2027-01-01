import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { providerFields } from "./lib/integrationFields";
import { profileValidator } from "./lib/restaurant";
import { menuContentValidator } from "./lib/menu";
import { noticeIndicatorValidator } from "./lib/notices";

/** The two services a day can be booked for (see `src/lib/booking.ts`). */
export const serviceValidator = v.union(v.literal("lunch"), v.literal("dinner"));

export const noticeDisplayValidator = v.union(v.literal("banner"), v.literal("popup"));

/**
 * Why a service can't be booked online. Each one has its own wording on the
 * booking page (`src/lib/booking-closures.ts`):
 *
 * - `nearly_full`: it might still have room, so customers are sent to
 *   WhatsApp to ask.
 * - `private_event`: the restaurant is booked for an event.
 * - `vacation`: the restaurant is closed for the staff's vacation.
 * - `closed`: the restaurant is closed (holiday, …).
 */
export const closureReasonValidator = v.union(
  v.literal("nearly_full"),
  v.literal("private_event"),
  v.literal("vacation"),
  v.literal("closed"),
);

/**
 * Delivery state of the WhatsApp confirmation, from YCloud.
 * - queued: saved, the send action hasn't run yet (or is retrying).
 * - accepted/sent/delivered/read/failed: YCloud's message status.
 * - not_configured: this deployment doesn't send (no YCLOUD_API_KEY, a local
 *   dev deployment, or WHATSAPP_SEND=off); nothing was sent.
 * - skipped: added in /admin without a confirmation, nothing was sent.
 */
export const whatsappStatus = v.union(
  v.literal("queued"),
  v.literal("accepted"),
  v.literal("sent"),
  v.literal("delivered"),
  v.literal("read"),
  v.literal("failed"),
  v.literal("not_configured"),
  v.literal("skipped"),
);

/**
 * Customers cancel with the link in their WhatsApp confirmation; staff cancel
 * in /admin when a customer asks in the chat.
 */
export const reservationStatusValidator = v.union(v.literal("confirmed"), v.literal("cancelled"));

/* --------------------------------------------------------------------------
 * Christmas take-away orders (/navidad). The types they mirror, and what each
 * value means, are in `lib/christmasMenu.ts`, `lib/christmasPickup.ts` and
 * `lib/christmasPayments.ts`.
 * ------------------------------------------------------------------------ */

export const orderLineValidator = v.object({
  combo: v.union(v.literal("sushi"), v.literal("chino"), v.literal("bombay")),
  vegan: v.boolean(),
  quantity: v.number(),
});

/** The day (`YYYY-MM-DD`) and slot (`HH:MM`) to pick it up. */
export const pickupValidator = v.object({ date: v.string(), time: v.string() });

/**
 * `transfer`: paid outside Mercado Pago, as agreed with the staff (a
 * transfer, cash…), who mark it received in /admin. The orders the staff add,
 * those placed on /navidad whose payment the staff received that way, and
 * those they moved off Mercado Pago while /admin offered "Pasar a
 * transferencia" (until December 2026). The name is from then; stored orders
 * carry it.
 */
export const paymentMethodValidator = v.union(v.literal("mercadopago"), v.literal("transfer"));

export const paymentStatusValidator = v.union(
  v.literal("unpaid"),
  v.literal("in_process"),
  v.literal("paid"),
  v.literal("rejected"),
  v.literal("refunded"),
  v.literal("review"),
);

/** A Mercado Pago checkout as last fetched (`lib/christmasPayments.ts`). */
export const mercadoPagoCheckoutValidator = v.object({
  id: v.string(),
  status: v.string(),
  statusDetail: v.optional(v.string()),
  amount: v.number(),
  currency: v.string(),
  lastUpdated: v.number(),
});

/** Staff cancel an order in /admin; customers ask in the WhatsApp chat. */
export const orderStatusValidator = v.union(v.literal("active"), v.literal("cancelled"));

/**
 * The staff asked in /admin for an order's Mercado Pago payment to be
 * returned (`christmasOrders.refundPayment`).
 *
 * - requested: on its way to Mercado Pago, or waiting to be tried again.
 * - accepted: Mercado Pago took it. The payment status turns to `refunded`
 *   when the checkout says so; this stays, as the record of who asked.
 * - failed: Mercado Pago refused, or didn't answer after the retries.
 */
export const refundRequestValidator = v.object({
  status: v.union(v.literal("requested"), v.literal("accepted"), v.literal("failed")),
  requestedAt: v.number(),
  /** Clerk user id of the staff member who asked. */
  requestedBy: v.string(),
  /**
   * Set while a run of `sendRefund` talks to Mercado Pago
   * (`lib/christmasPayments.ts`, `refundRunning`).
   */
  runningSince: v.optional(v.number()),
  /** Why it failed, as Mercado Pago said it. */
  error: v.optional(v.string()),
});

/** One WhatsApp message and how its delivery went, as on `reservations`. */
export const whatsappSendValidator = v.object({
  status: whatsappStatus,
  /** YCloud message id, used to match status webhooks. */
  messageId: v.optional(v.string()),
  attempts: v.number(),
  /** Last error from YCloud or WhatsApp, for the Convex dashboard. */
  error: v.optional(v.string()),
  updatedAt: v.number(),
});

export default defineSchema({
  restaurantIntegrations: defineTable({
    orgId: v.string(),
    primary: v.boolean(),
    version: v.number(),
    providers: providerFields,
  }).index("by_org", ["orgId"]).index("by_primary", ["primary"]),
  restaurants: defineTable({ orgId: v.string(), domain: v.optional(v.string()), profile: profileValidator })
    .index("by_domain", ["domain"])
    .index("by_org", ["orgId"])
    .index("by_slug", ["profile.slug"]),

  /**
   * The menu /menu shows, as the staff last saved it in /admin/menu
   * (`menu.ts`). One row per restaurant; until the first save there is none,
   * and the page shows `DEFAULT_MENU` (`lib/menu.ts`).
   */
  menus: defineTable({
    orgId: v.string(),
    content: menuContentValidator,
    /**
     * 1 on the first save, then one more on each. A save says which version
     * it was edited from, and is refused if someone saved another since.
     */
    version: v.number(),
    updatedAt: v.number(),
    /** Clerk user id of whoever saved it last. */
    updatedBy: v.string(),
  }).index("by_org", ["orgId"]),

  /**
   * Scheduled public notices, shared by Avisos and Cierres.
   */
  notices: defineTable({
    orgId: v.string(),
    /** Existing notices without a display keep their banner. */
    display: v.optional(noticeDisplayValidator),
    /** The full message, including on phones for a popup. */
    message: v.string(),
    /** Optional shorter version for the mobile banner. */
    shortMessage: v.optional(v.string()),
    indicator: v.optional(noticeIndicatorValidator),
    /** Set on the first edit and incremented on every subsequent notice save. */
    version: v.optional(v.number()),
    /** Increases on every linked closure change and survives staff review. */
    closureRevision: v.optional(v.number()),
    /** Set when linked days change, until staff have reviewed the announcement. */
    closureChangedAt: v.optional(v.number()),
    /** First and last day it shows (`YYYY-MM-DD`, Argentina), both included. */
    startDate: v.string(),
    endDate: v.string(),
    /** Clerk user id of whoever created it, and of whoever changed it last. */
    createdBy: v.string(),
    updatedBy: v.optional(v.string()),
  }).index("by_org_and_end", ["orgId", "endDate"]),

  /**
   * Services of a specific day that can't be booked online. At most one
   * active row per restaurant and date.
   */
  bookingClosures: defineTable({
    orgId: v.string(),
    /** `YYYY-MM-DD`, in the restaurant's (Argentina) calendar. */
    date: v.string(),
    services: v.array(serviceValidator),
    reason: closureReasonValidator,
    /** Internal note for the staff; never shown on the booking page. */
    note: v.optional(v.string()),
    /** A single announcement can cover several saved days. Staff only. */
    noticeId: v.optional(v.id("notices")),
    /** Clerk user id of whoever created it; informational only. */
    createdBy: v.string(),
    /** Keep every original day. Only the first day has a trash listing. */
    deleted: v.optional(v.object({
      at: v.number(),
      by: v.string(),
      groupId: v.id("bookingClosures"),
      through: v.optional(v.string()),
    })),
  })
    .index("by_org_deletion_date", ["orgId", "deleted.groupId", "date"])
    .index("by_org_deleted_end", ["orgId", "deleted.through"])
    .index("by_org_and_notice", ["orgId", "noticeId"]),

  /**
   * Bookings made on /reserva, confirmed on the spot, and those the staff add
   * in /admin (`reservations.ts`).
   */
  reservations: defineTable({
    /** The restaurant's Clerk organization. */
    orgId: v.string(),
    name: v.string(),
    /** WhatsApp number in E.164. Staff can add a booking without one. */
    phone: v.optional(v.string()),
    /** Restaurant-local date, `YYYY-MM-DD`. */
    date: v.string(),
    /** Slot start, `HH:MM`. */
    time: v.string(),
    people: v.number(),
    notes: v.optional(v.string()),
    /** Keep staff edits out of pending WhatsApp confirmations, including on repeats. */
    notesEditedByStaff: v.optional(v.boolean()),
    status: reservationStatusValidator,
    /**
     * Clerk user id of the staff member who added it in /admin. Unset for
     * bookings made on /reserva.
     */
    addedBy: v.optional(v.string()),
    /** Clerk user id of the staff member who cancelled it, from /admin. */
    cancelledBy: v.optional(v.string()),
    /** Set when the customer cancelled it with the link in the WhatsApp. */
    cancelledByCustomer: v.optional(v.boolean()),
    cancelledAt: v.optional(v.number()),
    /**
     * Clerk user id of the staff member who last changed it in /admin
     * (`reservations.update`), and when. Set on the booking, not its repeats.
     */
    editedBy: v.optional(v.string()),
    editedAt: v.optional(v.number()),
    /**
     * Ends the "Cancelar reserva" link in this row's WhatsApp confirmation
     * (`lib/cancelLink.ts`). Made when the confirmation is first sent, so
     * bookings that never got one have none.
     */
    cancelToken: v.optional(v.string()),
    /**
     * Set when the same phone, date and time was already booked: the same
     * table submitted again, not a second one. Never exposed to the browser.
     */
    duplicateOf: v.optional(v.id("reservations")),
    /** Staff follow-up belongs to this submission. A repeat gets its own confirmation. */
    confirmationResolution: v.optional(v.object({
      by: v.string(),
      at: v.number(),
      status: v.union(v.literal("failed"), v.literal("not_configured")),
    })),
    whatsapp: v.object({
      status: whatsappStatus,
      /** YCloud message id, used to match status webhooks. */
      messageId: v.optional(v.string()),
      attempts: v.number(),
      /** Last error from YCloud or WhatsApp, for the Convex dashboard. */
      error: v.optional(v.string()),
      updatedAt: v.number(),
    }),
  })
    .index("by_org", ["orgId"])
    .index("by_org_and_phone", ["orgId", "phone"])
    .index("by_org_phone_and_slot", ["orgId", "phone", "date", "time"])
    .index("by_org_and_date_and_time", ["orgId", "date", "time"])
    .index("by_whatsapp_message", ["whatsapp.messageId"])
    /** For the health check (`monitoring.ts`): sends that never finished. */
    .index("by_whatsapp_status", ["whatsapp.status", "whatsapp.updatedAt"])
    .index("by_cancel_token", ["cancelToken"]),

  /** Christmas take-away orders from /navidad (`christmasOrders.ts`). */
  christmasOrders: defineTable({
    /** The restaurant's Clerk organization. */
    orgId: v.string(),
    /**
     * 1, 2, 3…: what the staff call the order in /admin. Never shown to
     * customers, since it would tell them how many orders there are.
     */
    number: v.number(),
    /**
     * Ends the address of the order's page (`/navidad/pedido/<token>`), where
     * the customer pays and follows it. 256 random bits, like the cancel
     * links of bookings. /admin only gets it inside the payment link of an
     * order still to pay (`christmasOrders.list`).
     */
    token: v.string(),
    /**
     * The form's id for the submission that placed it, so sending it again
     * (a retry after a timeout) finds this order instead of placing another.
     */
    requestId: v.optional(v.string()),
    name: v.string(),
    /** WhatsApp number in E.164, e.g. "+5491128845383". */
    phone: v.string(),
    lines: v.array(orderLineValidator),
    /** Pesos, from the prices when it was placed. */
    total: v.number(),
    pickup: pickupValidator,
    notes: v.optional(v.string()),
    /**
     * Clerk user id of the staff member who added it in /admin
     * (`christmasOrders.add`). Unset for orders placed on /navidad.
     */
    addedBy: v.optional(v.string()),
    paymentMethod: paymentMethodValidator,
    /** Derived from the fields below (`paymentStatusOf`); kept for /admin. */
    paymentStatus: paymentStatusValidator,
    /** Set by the staff in /admin when a `transfer` payment arrives. */
    transferPaidAt: v.optional(v.number()),
    transferPaidBy: v.optional(v.string()),
    mercadoPago: v.object({
      /**
       * The checkout the customer is sent to, reused while it can be paid.
       * Unset once it ends (a rejected payment, its expiry, a payment
       * received outside Mercado Pago); paying again makes another.
       */
      checkoutId: v.optional(v.string()),
      checkoutUrl: v.optional(v.string()),
      /** Every checkout of this order that Mercado Pago was asked about. */
      checkouts: v.array(mercadoPagoCheckoutValidator),
    }),
    status: orderStatusValidator,
    cancelledBy: v.optional(v.string()),
    cancelledAt: v.optional(v.number()),
    /**
     * A cancelled order the staff deleted in /admin (`christmasOrders.remove`):
     * gone from the list, kept here. Never deleted for real, since a payment
     * can still arrive for it.
     */
    deletedAt: v.optional(v.number()),
    deletedBy: v.optional(v.string()),
    /** The last time the staff asked to return its Mercado Pago payment. */
    refund: v.optional(refundRequestValidator),
    /** Set in /admin when the customer takes the order away. */
    pickedUpAt: v.optional(v.number()),
    pickedUpBy: v.optional(v.string()),
    /** Clerk user id of whoever last changed the pickup in /admin, and when. */
    editedBy: v.optional(v.string()),
    editedAt: v.optional(v.number()),
    /**
     * Its WhatsApp confirmation, sent once it's paid with Mercado Pago, at
     * most once (`christmasWhatsapp.ts`).
     */
    whatsapp: v.optional(whatsappSendValidator),
  })
    .index("by_org_and_number", ["orgId", "number"])
    .index("by_token", ["token"])
    .index("by_org", ["orgId"])
    .index("by_org_and_phone", ["orgId", "phone"])
    .index("by_whatsapp_message", ["whatsapp.messageId"])
    /** For the health check (`monitoring.ts`): sends and refunds that never finished. */
    .index("by_whatsapp_status", ["whatsapp.status", "whatsapp.updatedAt"])
    .index("by_refund_status", ["refund.status", "refund.requestedAt"]),
});

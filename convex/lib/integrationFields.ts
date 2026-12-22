import { v, type Infer } from "convex/values";

// Keys and signing secrets are encrypted separately. The remaining settings are
// private to the restaurant and editable without re-entering credentials.
export const paymentFields = v.object({
  token: v.string(),
  secret: v.string(),
  descriptor: v.string(),
});
export const whatsappFields = v.object({
  key: v.string(),
  secret: v.string(),
  from: v.string(),
  language: v.string(),
  booking: v.string(),
  bookingNotes: v.string(),
  order: v.string(),
  orderNotes: v.string(),
  enabled: v.boolean(),
});
export const providerFields = v.object({
  payment: v.optional(paymentFields),
  whatsapp: v.optional(whatsappFields),
});
export type Providers = Infer<typeof providerFields>;

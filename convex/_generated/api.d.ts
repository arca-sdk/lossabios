/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as auth from "../auth.js";
import type * as bookingClosures from "../bookingClosures.js";
import type * as christmasOrders from "../christmasOrders.js";
import type * as christmasWhatsapp from "../christmasWhatsapp.js";
import type * as crons from "../crons.js";
import type * as http from "../http.js";
import type * as integrations from "../integrations.js";
import type * as lib_cancelLink from "../lib/cancelLink.js";
import type * as lib_christmasMenu from "../lib/christmasMenu.js";
import type * as lib_christmasPayments from "../lib/christmasPayments.js";
import type * as lib_christmasPickup from "../lib/christmasPickup.js";
import type * as lib_closureNotices from "../lib/closureNotices.js";
import type * as lib_confirmationTemplate from "../lib/confirmationTemplate.js";
import type * as lib_domains from "../lib/domains.js";
import type * as lib_hmac from "../lib/hmac.js";
import type * as lib_httpClient from "../lib/httpClient.js";
import type * as lib_integrationFields from "../lib/integrationFields.js";
import type * as lib_menu from "../lib/menu.js";
import type * as lib_mercadoPago from "../lib/mercadoPago.js";
import type * as lib_notices from "../lib/notices.js";
import type * as lib_orderTemplates from "../lib/orderTemplates.js";
import type * as lib_phone from "../lib/phone.js";
import type * as lib_repeats from "../lib/repeats.js";
import type * as lib_reservationRules from "../lib/reservationRules.js";
import type * as lib_restaurant from "../lib/restaurant.js";
import type * as lib_restaurantConfig from "../lib/restaurantConfig.js";
import type * as lib_sentry from "../lib/sentry.js";
import type * as lib_siteContent from "../lib/siteContent.js";
import type * as lib_upcoming from "../lib/upcoming.js";
import type * as lib_whatsappDelivery from "../lib/whatsappDelivery.js";
import type * as lib_whatsappStatus from "../lib/whatsappStatus.js";
import type * as lib_ycloud from "../lib/ycloud.js";
import type * as lib_ycloudSignature from "../lib/ycloudSignature.js";
import type * as menu from "../menu.js";
import type * as monitoring from "../monitoring.js";
import type * as notices from "../notices.js";
import type * as reservations from "../reservations.js";
import type * as restaurants from "../restaurants.js";
import type * as whatsapp from "../whatsapp.js";
import type * as ycloudSetup from "../ycloudSetup.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  auth: typeof auth;
  bookingClosures: typeof bookingClosures;
  christmasOrders: typeof christmasOrders;
  christmasWhatsapp: typeof christmasWhatsapp;
  crons: typeof crons;
  http: typeof http;
  integrations: typeof integrations;
  "lib/cancelLink": typeof lib_cancelLink;
  "lib/christmasMenu": typeof lib_christmasMenu;
  "lib/christmasPayments": typeof lib_christmasPayments;
  "lib/christmasPickup": typeof lib_christmasPickup;
  "lib/closureNotices": typeof lib_closureNotices;
  "lib/confirmationTemplate": typeof lib_confirmationTemplate;
  "lib/domains": typeof lib_domains;
  "lib/hmac": typeof lib_hmac;
  "lib/httpClient": typeof lib_httpClient;
  "lib/integrationFields": typeof lib_integrationFields;
  "lib/menu": typeof lib_menu;
  "lib/mercadoPago": typeof lib_mercadoPago;
  "lib/notices": typeof lib_notices;
  "lib/orderTemplates": typeof lib_orderTemplates;
  "lib/phone": typeof lib_phone;
  "lib/repeats": typeof lib_repeats;
  "lib/reservationRules": typeof lib_reservationRules;
  "lib/restaurant": typeof lib_restaurant;
  "lib/restaurantConfig": typeof lib_restaurantConfig;
  "lib/sentry": typeof lib_sentry;
  "lib/siteContent": typeof lib_siteContent;
  "lib/upcoming": typeof lib_upcoming;
  "lib/whatsappDelivery": typeof lib_whatsappDelivery;
  "lib/whatsappStatus": typeof lib_whatsappStatus;
  "lib/ycloud": typeof lib_ycloud;
  "lib/ycloudSignature": typeof lib_ycloudSignature;
  menu: typeof menu;
  monitoring: typeof monitoring;
  notices: typeof notices;
  reservations: typeof reservations;
  restaurants: typeof restaurants;
  whatsapp: typeof whatsapp;
  ycloudSetup: typeof ycloudSetup;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};

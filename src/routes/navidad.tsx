import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ConvexError } from "convex/values";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  Gift,
  Loader2,
  MapPin,
  Minus,
  NotebookPen,
  Plus,
  ShoppingBag,
  Smartphone,
  User,
} from "lucide-react";

import { api } from "../../convex/_generated/api";
import type { ChristmasOrderError } from "../../convex/christmasOrders";
import {
  COMBOS,
  MAX_QUANTITY_PER_LINE,
  formatLine,
  formatPrice,
  lineNameZh,
  orderTotal,
  type ComboId,
  type OrderLine,
} from "../../convex/lib/christmasMenu";
import {
  COUPON_BEFORE_DATE,
  ORDERS_LAST_DATE,
  PICKUP_DATE,
  PICKUP_HOURS,
  PICKUP_SLOTS,
  couponOffered,
  ordersOpen,
  validatePickupTime,
  type Pickup,
} from "../../convex/lib/christmasPickup";
import {
  formatWhatsappNumber,
  normalizeWhatsappNumber,
} from "../../convex/lib/phone";
import {
  NAME_MAX_LENGTH,
  NOTES_MAX_LENGTH,
  formatLongDate,
  validateName,
} from "../../convex/lib/reservationRules";
import {
  BookingPageLogo,
  BookingPageShell,
  brandAccent,
  brandText,
} from "@/components/booking-page";
import { Es, LangSwitch, Zh } from "@/components/lang";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { buildWhatsappUrl } from "@/lib/booking";
import { typedOrderMessage } from "@/lib/christmas-orders";
import {
  formatDateZh,
  formatDayMonth,
  formatLongDateZh,
  localizeMessage,
} from "@/lib/christmas-zh";
import { useLang, type Lang } from "@/lib/lang";
import { TimeoutError, withTimeout } from "@/lib/with-timeout";
import { cn } from "@/lib/utils";

const TITLE = "Menú navideño para llevar - Los Sabios";
const TITLE_ZH = "聖誕外帶套餐 - Los Sabios";
const DESCRIPTION =
  "Pedí el menú navideño de Los Sabios para llevar: sushi, menú chino y picada, también en versión vegana.";

export const Route = createFileRoute("/navidad")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:image", content: "/LOGOS6.svg" },
      { property: "og:type", content: "website" },
    ],
  }),
  component: Navidad,
});

/* --------------------------------------------------------------------------
 * Configuration
 *
 * The combos and prices live in `convex/lib/christmasMenu.ts` and the pickup
 * rules in `convex/lib/christmasPickup.ts`, shared with the backend that
 * takes the order (`convex/christmasOrders.ts`).
 * ------------------------------------------------------------------------ */

const RESTAURANT_ADDRESS = "Av. Corrientes 3733, CABA";
/** `PICKUP_HOURS`, for the Chinese. */
const PICKUP_HOURS_ZH = `${PICKUP_SLOTS[0]} 至 17:00`;

/**
 * How long to wait for the order to be saved. Opening Mercado Pago's
 * checkout can take up to 15 s on its own (`convex/lib/mercadoPago.ts`).
 */
const SUBMIT_TIMEOUT_MS = 20_000;
const NO_ANSWER_MESSAGE =
  "No pudimos comunicarnos con el restaurante para guardar tu pedido. Revisá tu conexión e intentá de nuevo, o escribinos por WhatsApp.";
/** For Chinese readers, before whatever a failed submit says: that may come from the backend, in Spanish only. */
const SUBMIT_ERROR_ZH =
  "訂單未能送出。請檢查網路後再試一次，或透過 WhatsApp 聯絡我們。";
const RESTAURANT_MAPS_URL = "https://maps.app.goo.gl/WrFzpjL4uaYg4vf47";

const fieldClass =
  "w-full rounded-md border border-[#7c6344]/25 bg-white/80 px-3 py-2 text-sm text-[#5a4830] shadow-sm transition-colors placeholder:text-[#7c6344]/50 focus:border-[#7c6344]/50 focus:outline-none focus:ring-2 focus:ring-[#7c6344]/30 disabled:cursor-not-allowed disabled:opacity-50";
const labelClass = cn(
  "mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide",
  brandAccent,
);
const fieldErrorClass =
  "border-[#a13d2a]/60 focus:border-[#a13d2a]/70 focus:ring-[#a13d2a]/25";
const errorTextClass = "mt-1 text-xs font-medium text-[#a13d2a]";
const hintClass = "mt-1 text-xs text-[#7c6344]/70";
/** A field's label in Chinese, which has no capitals to space out. */
const labelZhClass = "text-sm tracking-normal";
const cardClass =
  "border-[#7c6344]/15 bg-white/70 shadow-lg backdrop-blur-md";

/** `sushi:clasica`, `sushi:vegana`… one per row of steppers. */
type LineKey = `${ComboId}:${"clasica" | "vegana"}`;

function lineKey(combo: ComboId, vegan: boolean): LineKey {
  return `${combo}:${vegan ? "vegana" : "clasica"}`;
}

type OrderFormValues = {
  quantities: Partial<Record<LineKey, number>>;
  /** The slot on `PICKUP_DATE`. */
  time: string;
  name: string;
  phone: string;
  notes: string;
};

const defaultValues: OrderFormValues = {
  quantities: {},
  time: "",
  name: "",
  phone: "",
  notes: "",
};

/** The order's rows, in menu order, from the steppers. */
function linesOf(quantities: OrderFormValues["quantities"]): OrderLine[] {
  return COMBOS.flatMap((combo) =>
    [false, true].flatMap((vegan): OrderLine[] => {
      const quantity = quantities[lineKey(combo.id, vegan)] ?? 0;
      return quantity > 0 ? [{ combo: combo.id, vegan, quantity }] : [];
    }),
  );
}

/** The pickup as typed, or null while no time is picked. */
function pickupOf(values: OrderFormValues): Pickup | null {
  return values.time ? { date: PICKUP_DATE, time: values.time } : null;
}

function validatePhone(value: string): string | undefined {
  const result = normalizeWhatsappNumber(value);
  return result.ok ? undefined : result.error;
}

function getErrorMessage(errors: unknown[]): string | undefined {
  const firstError = errors[0];
  if (!firstError) return undefined;
  if (typeof firstError === "string") return firstError;
  if (typeof firstError === "object" && "message" in firstError) {
    const message = (firstError as { message?: unknown }).message;
    return typeof message === "string" ? message : undefined;
  }
  return String(firstError);
}

/** The field's error, in the visitor's language. */
function toFieldErrors(error: string | undefined, lang: Lang) {
  return error ? [{ message: localizeMessage(error, lang) }] : undefined;
}

/** The title of one of the form's cards: "1. Elegí tu pedido", "1. 選擇套餐". */
function StepTitle({
  step,
  es,
  zh,
}: {
  step: number;
  es: string;
  zh: string;
}) {
  return (
    <CardTitle className={cn("text-xl", brandText)}>
      {step}. <Es>{es}</Es>
      <Zh>{zh}</Zh>
    </CardTitle>
  );
}

/** Message for a failed `christmasOrders.place` call. */
function submitErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as Partial<ChristmasOrderError> | undefined;
    if (data?.message) return data.message;
  }
  return "No pudimos guardar el pedido. Revisá tu conexión e intentá de nuevo, o escribinos por WhatsApp.";
}

/** Inline link that opens a WhatsApp chat with `message` already typed. */
function WhatsappLink({
  message,
  children,
}: {
  message: string;
  children: ReactNode;
}) {
  return (
    <a
      href={buildWhatsappUrl(message)}
      target="_blank"
      rel="noopener noreferrer"
      className="font-semibold underline underline-offset-2"
    >
      {children}
    </a>
  );
}

/* --------------------------------------------------------------------------
 * Page
 * ------------------------------------------------------------------------ */

function Navidad() {
  // The restaurant's "now" decides whether orders are still taken;
  // `christmasOrders.place` checks it again.
  const open = useMemo(() => ordersOpen(Date.now()), []);
  const coupon = useMemo(() => couponOffered(Date.now()), []);

  // The tab's title is part of the prerendered page, in Spanish.
  const lang = useLang();
  useEffect(() => {
    document.title = lang === "zh" ? TITLE_ZH : TITLE;
  }, [lang]);

  return (
    <BookingPageShell lang={lang === "zh" ? "zh-Hant" : undefined}>
      <div className="mb-6 flex items-center justify-between gap-3">
        <Link
          to="/menu"
          className={cn(
            "inline-flex items-center gap-1.5 text-sm font-medium transition-colors hover:underline",
            brandAccent,
          )}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <Es>Volver al menú</Es>
          <Zh>返回菜單</Zh>
        </Link>
        <LangSwitch />
      </div>

      <header className="mb-10 text-center">
        <BookingPageLogo />
        <h1
          className={cn(
            "text-4xl font-bold tracking-tight sm:text-5xl",
            brandText,
          )}
        >
          <Es>Menú navideño para llevar</Es>
          <Zh>聖誕外帶套餐</Zh>
        </h1>
        <p
          className={cn(
            "mx-auto mt-3 max-w-lg text-sm sm:text-base",
            brandAccent,
          )}
        >
          <Es>
            Elegí tus combos y pagá con Mercado Pago. Lo retirás el{" "}
            {formatLongDate(PICKUP_DATE)}, {PICKUP_HOURS}, en{" "}
            {RESTAURANT_ADDRESS}.
          </Es>
          <Zh>
            選好套餐後以 Mercado Pago 付款，{formatLongDateZh(PICKUP_DATE)}{" "}
            {PICKUP_HOURS_ZH} 到店取餐（{RESTAURANT_ADDRESS}）。
          </Zh>
        </p>
        <p className={cn("mt-2 text-xs", brandAccent)}>
          <Es>Pedidos hasta el {formatLongDate(ORDERS_LAST_DATE)}.</Es>
          <Zh>預訂截止日：{formatLongDateZh(ORDERS_LAST_DATE)}</Zh>
        </p>
        {open && coupon && <CouponNotice />}
      </header>

      {open ? <OrderForm /> : <OrdersClosed />}
    </BookingPageShell>
  );
}

/**
 * The gift for ordering early, in the flyer's red and gold. The banner on
 * the other pages says the same (`promos/navidad-promo.tsx`); it isn't shown
 * here, where this takes its place.
 */
function CouponNotice() {
  return (
    <p className="mx-auto mt-5 flex max-w-md items-center gap-3 rounded-xl border border-[#c9a04e]/60 bg-[#fdf6df]/90 px-4 py-3 text-left text-sm text-[#8a1c1c] shadow-sm">
      <Gift className="size-6 shrink-0" aria-hidden="true" />
      <strong className="font-bold">
        <Es>
          Pedí antes del {formatDayMonth(COUPON_BEFORE_DATE)} y llevate un
          voucher 2x1.
        </Es>
        <Zh>
          {formatDateZh(COUPON_BEFORE_DATE)}前預訂，贈送一張 2x1 優惠餐券。
        </Zh>
      </strong>
    </p>
  );
}

function OrdersClosed() {
  return (
    <Card className={cardClass}>
      <CardContent className="space-y-3 py-2 text-center">
        <h2 className={cn("text-xl font-bold", brandText)}>
          <Es>Ya cerramos los pedidos de Navidad</Es>
          <Zh>聖誕預訂已截止</Zh>
        </h2>
        <p className={cn("text-sm", brandAccent)}>
          <Es>
            ¡Gracias a todos los que pidieron! Si necesitás algo para estas
            fiestas,{" "}
            <WhatsappLink message="¡Hola! Quería consultar por el menú navideño.">
              escribinos por WhatsApp
            </WhatsappLink>
            .
          </Es>
          <Zh>
            感謝大家的訂購！如有需要，歡迎
            <WhatsappLink message="¡Hola! Quería consultar por el menú navideño.">
              透過 WhatsApp 與我們聯絡
            </WhatsappLink>
            。
          </Zh>
        </p>
      </CardContent>
    </Card>
  );
}

function OrderForm() {
  const navigate = useNavigate();
  // Public pages have no Convex provider (see __root.tsx); the router's
  // client sends the action.
  const { convexClient } = Route.useRouteContext();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  // What the last submit sent, for the WhatsApp link when it failed.
  const [submitted, setSubmitted] = useState(defaultValues);
  // The summary by the pay button, once it is on the page: the bar that
  // follows the screen gives way to it.
  const [summary, setSummary] = useState<HTMLElement | null>(null);
  const atSummary = useScrolledTo(summary);

  // Set once the customer is on their way to an order's page, so an order
  // saved late (see below) doesn't take them away from a newer one.
  const leaving = useRef(false);

  // One id per order as typed. Sent again (a retry after the timeout), the
  // backend answers with the order it already saved instead of a second one;
  // changing anything makes it a new order.
  const lastRequest = useRef<{ order: string; id: string } | null>(null);
  function requestIdFor(order: object): string {
    const typed = JSON.stringify(order);
    if (lastRequest.current?.order !== typed) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      const id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      lastRequest.current = { order: typed, id };
    }
    return lastRequest.current.id;
  }

  /**
   * Opens the saved order's page, then Mercado Pago's checkout when there is
   * one. The order's page takes this page's place in the history, so going
   * back from Mercado Pago lands on the saved order instead of a form that
   * would place it again.
   */
  async function openOrder(
    result: { token: string; checkoutUrl?: string },
    { checkout }: { checkout: boolean },
  ) {
    if (leaving.current) return;
    leaving.current = true;
    const checkoutUrl = checkout ? result.checkoutUrl : undefined;
    if (checkoutUrl) setRedirecting(true);
    await navigate({
      to: "/navidad/pedido/$token",
      params: { token: result.token },
      // Saved, but its checkout didn't open: the page says so.
      search: result.checkoutUrl ? {} : { error: "checkout" },
      replace: true,
    });
    if (checkoutUrl) window.location.assign(checkoutUrl);
  }

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      setSubmitted(value);
      setSubmitError(null);
      const order = {
        name: value.name,
        phone: value.phone,
        lines: linesOf(value.quantities),
        pickupTime: value.time,
        notes: value.notes || undefined,
      };
      const requestId = requestIdFor(order);
      const request = convexClient.action(api.christmasOrders.place, {
        ...order,
        requestId,
      });
      try {
        const result = await withTimeout(request, SUBMIT_TIMEOUT_MS);
        await openOrder(result, { checkout: true });
      } catch (error) {
        setRedirecting(false);
        if (error instanceof TimeoutError) {
          // The call goes on, and the order may still be saved once the
          // connection is back: then show it, without jumping to Mercado
          // Pago (its page has the button). Unless the customer has since
          // sent a different order: that's the one to show.
          request
            .then((result) => {
              if (lastRequest.current?.id !== requestId) return;
              return openOrder(result, { checkout: false });
            })
            .catch(() => {});
          setSubmitError(NO_ANSWER_MESSAGE);
        } else {
          setSubmitError(submitErrorMessage(error));
        }
      }
    },
  });

  const values = useStore(form.store, (state) => state.values);
  const isSubmitting = useStore(form.store, (state) => state.isSubmitting);
  const lines = linesOf(values.quantities);
  const total = orderTotal(lines);
  const busy = isSubmitting || redirecting;
  // For what can't be written twice on the page: placeholders and the
  // messages of the checks.
  const lang = useLang();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void form.handleSubmit();
      }}
      noValidate
      className="space-y-6"
    >
      {/* ----- 1. The order ----- */}
      <Card className={cardClass}>
        <CardHeader>
          <StepTitle step={1} es="Elegí tu pedido" zh="選擇套餐" />
          <CardDescription className={brandAccent}>
            <Es>
              Todos los combos tienen versión vegana al mismo precio. Si
              querés saber qué cambia,{" "}
              <WhatsappLink message="¡Hola! Quería consultar por la versión vegana del menú navideño.">
                consultanos por WhatsApp
              </WhatsappLink>
              .
            </Es>
            <Zh>
              所有套餐皆有純素版本，價格相同。想了解差異，歡迎
              <WhatsappLink message="¡Hola! Quería consultar por la versión vegana del menú navideño.">
                透過 WhatsApp 詢問
              </WhatsappLink>
              。
            </Zh>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form.Field
            name="quantities"
            validators={{
              onSubmit: ({ value }) =>
                linesOf(value).length === 0
                  ? "Elegí al menos un combo."
                  : undefined,
            }}
          >
            {(field) => {
              const error = getErrorMessage(field.state.meta.errors);
              return (
                <div className="space-y-4">
                  {COMBOS.map((combo) => (
                    <ComboCard
                      key={combo.id}
                      combo={combo}
                      quantities={field.state.value}
                      onChange={(key, quantity) =>
                        field.handleChange({
                          ...field.state.value,
                          [key]: quantity,
                        })
                      }
                    />
                  ))}
                  {error && (
                    <p role="alert" className={errorTextClass}>
                      {localizeMessage(error, lang)}
                    </p>
                  )}
                </div>
              );
            }}
          </form.Field>
        </CardContent>
      </Card>

      {/* ----- 2. Pickup ----- */}
      <Card className={cardClass}>
        <CardHeader>
          <StepTitle step={2} es="Retiro" zh="取餐" />
          <CardDescription className={brandAccent}>
            <Es>
              Todos los pedidos se retiran el {formatLongDate(PICKUP_DATE)},{" "}
              {PICKUP_HOURS}, en{" "}
            </Es>
            <Zh>
              所有訂單皆於 {formatLongDateZh(PICKUP_DATE)} {PICKUP_HOURS_ZH}{" "}
              到店取餐：
            </Zh>
            <a
              href={RESTAURANT_MAPS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2"
            >
              {RESTAURANT_ADDRESS}
            </a>
            <Es>.</Es>
            <Zh>。</Zh>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form.Field
            name="time"
            validators={{
              // The empty check is left to submit.
              onChange: ({ value }) =>
                value ? validatePickupTime(value) : undefined,
              onSubmit: ({ value }) => validatePickupTime(value),
            }}
          >
            {(field) => {
              const error = getErrorMessage(field.state.meta.errors);
              return (
                <Field data-invalid={Boolean(error)}>
                  <FieldLabel htmlFor={field.name} className={labelClass}>
                    <Clock className="size-4" aria-hidden="true" />
                    <Es>Horario</Es>
                    <Zh className={labelZhClass}>取餐時間</Zh>
                  </FieldLabel>
                  <Select
                    value={field.state.value}
                    onValueChange={(value) => {
                      if (value === null) return;
                      field.handleChange(value);
                    }}
                  >
                    <SelectTrigger
                      id={field.name}
                      onBlur={field.handleBlur}
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? "time-error" : undefined}
                      className={cn(fieldClass, error && fieldErrorClass)}
                    >
                      <SelectValue>
                        {field.state.value
                          ? `${field.state.value} hs`
                          : lang === "zh"
                            ? "請選擇時間"
                            : "Elegí el horario"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {PICKUP_SLOTS.map((slot) => (
                        <SelectItem key={slot} value={slot}>
                          {slot} hs
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError
                    id="time-error"
                    className={errorTextClass}
                    errors={toFieldErrors(error, lang)}
                  />
                  {!error && (
                    <FieldDescription className={hintClass}>
                      <Es>Tu pedido va a estar listo a esa hora.</Es>
                      <Zh>餐點將於該時間備妥。</Zh>
                    </FieldDescription>
                  )}
                </Field>
              );
            }}
          </form.Field>
        </CardContent>
      </Card>

      {/* ----- 3. Contact ----- */}
      <Card className={cardClass}>
        <CardHeader>
          <StepTitle step={3} es="Tus datos" zh="聯絡資料" />
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <form.Field
              name="name"
              validators={{
                onChange: ({ value }) => validateName(value),
                onSubmit: ({ value }) => validateName(value),
              }}
            >
              {(field) => {
                const error = getErrorMessage(field.state.meta.errors);
                return (
                  <Field data-invalid={Boolean(error)}>
                    <FieldLabel htmlFor={field.name} className={labelClass}>
                      <User className="size-4" aria-hidden="true" />
                      <Es>Nombre</Es>
                      <Zh className={labelZhClass}>姓名</Zh>
                    </FieldLabel>
                    <Input
                      id={field.name}
                      name={field.name}
                      type="text"
                      autoComplete="name"
                      required
                      maxLength={NAME_MAX_LENGTH}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder={
                        lang === "zh" ? "例：王小明" : "Ej: María González"
                      }
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? "name-error" : "name-description"}
                      className={cn(fieldClass, error && fieldErrorClass)}
                    />
                    <FieldError
                      id="name-error"
                      className={errorTextClass}
                      errors={toFieldErrors(error, lang)}
                    />
                    {!error && (
                      <FieldDescription id="name-description" className={hintClass}>
                        <Es>El pedido se retira a este nombre.</Es>
                        <Zh>取餐時請報此姓名。</Zh>
                      </FieldDescription>
                    )}
                  </Field>
                );
              }}
            </form.Field>

            <form.Field
              name="phone"
              validators={{
                // Don't flag a half-typed number; check once the customer
                // leaves the field, then live while they fix it.
                onChange: ({ value, fieldApi }) =>
                  fieldApi.state.meta.isBlurred
                    ? validatePhone(value)
                    : undefined,
                onBlur: ({ value }) => validatePhone(value),
                onSubmit: ({ value }) => validatePhone(value),
              }}
            >
              {(field) => {
                const error = getErrorMessage(field.state.meta.errors);
                const normalized = normalizeWhatsappNumber(field.state.value);
                return (
                  <Field data-invalid={Boolean(error)}>
                    <FieldLabel htmlFor={field.name} className={labelClass}>
                      <Smartphone className="size-4" aria-hidden="true" />
                      WhatsApp
                    </FieldLabel>
                    <Input
                      id={field.name}
                      name={field.name}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      required
                      maxLength={25}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder={
                        lang === "zh" ? "例：11 2884-5383" : "Ej: 11 2884-5383"
                      }
                      aria-invalid={Boolean(error)}
                      aria-describedby={
                        error ? "phone-error" : "phone-description"
                      }
                      className={cn(fieldClass, error && fieldErrorClass)}
                    />
                    <FieldError
                      id="phone-error"
                      className={errorTextClass}
                      errors={toFieldErrors(error, lang)}
                    />
                    {!error && (
                      <FieldDescription
                        id="phone-description"
                        className={hintClass}
                      >
                        <Es>
                          {normalized.ok
                            ? `Te mandamos los avisos del pedido al ${formatWhatsappNumber(normalized.e164)}.`
                            : "Te mandamos los avisos del pedido a este número."}
                        </Es>
                        <Zh>
                          {normalized.ok
                            ? `訂單通知將傳送至 ${formatWhatsappNumber(normalized.e164)}。`
                            : "訂單通知將傳送至此號碼。"}
                        </Zh>
                      </FieldDescription>
                    )}
                  </Field>
                );
              }}
            </form.Field>

            <form.Field name="notes">
              {(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name} className={labelClass}>
                    <NotebookPen className="size-4" aria-hidden="true" />
                    <Es>
                      Notas{" "}
                      <span className="font-normal normal-case opacity-70">
                        (opcional)
                      </span>
                    </Es>
                    <Zh className={labelZhClass}>
                      備註<span className="font-normal opacity-70">（選填）</span>
                    </Zh>
                  </FieldLabel>
                  <Textarea
                    id={field.name}
                    name={field.name}
                    rows={3}
                    maxLength={NOTES_MAX_LENGTH}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder={
                      lang === "zh"
                        ? "過敏、代領人等"
                        : "Alergias, quién lo pasa a buscar, etc."
                    }
                    className={cn(fieldClass, "resize-none")}
                  />
                </Field>
              )}
            </form.Field>
          </FieldGroup>
        </CardContent>
      </Card>

      {/* ----- 4. Payment ----- */}
      <Card className={cardClass}>
        <CardHeader>
          <StepTitle step={4} es="Pago" zh="付款" />
          <CardDescription className={brandAccent}>
            <Es>
              Pagás con Mercado Pago: tarjeta de crédito o débito, o dinero en
              tu cuenta. Te llevamos a pagar al confirmar, y el pedido queda
              confirmado cuando recibimos el pago.
            </Es>
            <Zh>
              以 Mercado Pago
              付款：信用卡、簽帳卡或帳戶餘額皆可。確認後將前往付款頁面，收到款項後訂單即成立。
            </Zh>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <OrderSummary ref={setSummary} lines={lines} total={total} />

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#a13d2a]/30 bg-[#fbeee9]/90 p-3 text-sm text-[#a13d2a]"
            >
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <p>
                <Zh>{SUBMIT_ERROR_ZH} </Zh>
                {submitError}{" "}
                <WhatsappLink
                  message={typedOrderMessage(
                    linesOf(submitted.quantities),
                    pickupOf(submitted),
                    "La página no me dejó completarlo.",
                  )}
                >
                  <Es>Abrir el chat de WhatsApp</Es>
                  <Zh>開啟 WhatsApp 對話</Zh>
                </WhatsappLink>
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className={cn(
              buttonVariants(),
              "h-11 w-full gap-2 bg-[#5a4830] px-4 text-base font-semibold text-white shadow-md transition-colors hover:bg-[#4a3b27] focus-visible:ring-[#7c6344]/40",
            )}
          >
            {busy ? (
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />
            ) : (
              <ShoppingBag className="size-5" aria-hidden="true" />
            )}
            <Es>
              {redirecting
                ? "Abriendo Mercado Pago…"
                : isSubmitting
                  ? "Guardando el pedido…"
                  : total > 0
                    ? `Ir a pagar ${formatPrice(total)}`
                    : "Ir a pagar"}
            </Es>
            <Zh>
              {redirecting
                ? "正在開啟 Mercado Pago…"
                : isSubmitting
                  ? "正在儲存訂單…"
                  : total > 0
                    ? `前往付款 ${formatPrice(total)}`
                    : "前往付款"}
            </Zh>
          </button>

          <p className="text-center text-xs text-[#7c6344]/70">
            <Es>
              Al hacer el pedido, aceptás recibir por WhatsApp la confirmación
              y los avisos sobre tu pedido.
            </Es>
            <Zh>送出訂單即表示您同意透過 WhatsApp 接收訂單確認與通知。</Zh>
          </p>
        </CardContent>
      </Card>

      <OrderBar lines={lines} total={total} shown={lines.length > 0 && !atSummary} />
    </form>
  );
}

/* --------------------------------------------------------------------------
 * Pieces
 * ------------------------------------------------------------------------ */

function ComboCard({
  combo,
  quantities,
  onChange,
}: {
  combo: (typeof COMBOS)[number];
  quantities: OrderFormValues["quantities"];
  onChange: (key: LineKey, quantity: number) => void;
}) {
  const headingId = `combo-${combo.id}`;
  // For the steppers' labels, which are read out, not shown.
  const lang = useLang();
  return (
    <article
      aria-labelledby={headingId}
      className="rounded-xl border border-[#7c6344]/20 bg-[#f7f1e2]/70 p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 id={headingId} className={cn("text-base font-semibold", brandText)}>
            <Es>{combo.name}</Es>
            <Zh>{combo.zh.name}</Zh>
          </h3>
          <p className="mt-0.5 text-xs text-[#7c6344]">
            <Es>{combo.serves}</Es>
            <Zh>{combo.zh.serves}</Zh>
          </p>
        </div>
        <p className={cn("shrink-0 text-lg font-bold", brandText)}>
          {formatPrice(combo.price)}
        </p>
      </div>
      {combo.summary && (
        <p className="mt-2 text-sm text-[#7c6344]">
          <Es>{combo.summary}</Es>
          <Zh>{combo.zh.summary}</Zh>
        </p>
      )}

      <details className="group mt-2 text-sm text-[#5a4830]">
        <summary className="flex cursor-pointer list-none items-center gap-1 font-medium text-[#7c6344] [&::-webkit-details-marker]:hidden">
          <Es>Qué incluye</Es>
          <Zh>套餐內容</Zh>
          <ChevronDown
            className="size-4 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="mt-2 space-y-2">
          {combo.sections.map((section) => (
            <div key={section.title}>
              <p className="font-semibold">
                <Es>{section.title}</Es>
                <Zh>{section.zh.title}</Zh>
              </p>
              <p className="text-[#7c6344]">
                <Es>{section.items.join(" · ")}</Es>
                <Zh>{section.zh.items.join(" · ")}</Zh>
              </p>
            </div>
          ))}
          <p className="text-[#7c6344]">
            <Es>{combo.extras.join(" ")}</Es>
            <Zh>{combo.zh.extras.join(" ")}</Zh>
          </p>
        </div>
      </details>

      <div className="mt-3 divide-y divide-[#7c6344]/10 border-t border-[#7c6344]/10">
        {[false, true].map((vegan) => {
          const key = lineKey(combo.id, vegan);
          const label = vegan ? "Versión vegana" : "Versión clásica";
          const labelZh = vegan ? "純素版" : "經典版";
          return (
            <div key={key} className="flex items-center justify-between gap-3 py-2">
              <span className={cn("text-sm", brandText)}>
                <Es>{label}</Es>
                <Zh>{labelZh}</Zh>
              </span>
              <QuantityStepper
                value={quantities[key] ?? 0}
                onChange={(quantity) => onChange(key, quantity)}
                label={
                  lang === "zh"
                    ? `${combo.zh.name}，${labelZh}`
                    : `${combo.name}, ${label.toLowerCase()}`
                }
                lang={lang}
              />
            </div>
          );
        })}
      </div>
    </article>
  );
}

function QuantityStepper({
  value,
  onChange,
  label,
  lang,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  lang: Lang;
}) {
  const zh = lang === "zh";
  const stepClass =
    "flex size-9 items-center justify-center rounded-full border border-[#7c6344]/30 bg-white/80 text-[#5a4830] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <button
        type="button"
        className={stepClass}
        onClick={() => onChange(Math.max(0, value - 1))}
        disabled={value === 0}
        aria-label={zh ? `減少一份：${label}` : `Quitar uno: ${label}`}
      >
        <Minus className="size-4" aria-hidden="true" />
      </button>
      <output
        aria-live="polite"
        aria-label={zh ? `數量：${label}` : `Cantidad: ${label}`}
        className={cn("w-6 text-center text-base font-semibold tabular-nums", brandText)}
      >
        {value}
      </output>
      <button
        type="button"
        className={stepClass}
        onClick={() => onChange(Math.min(MAX_QUANTITY_PER_LINE, value + 1))}
        disabled={value >= MAX_QUANTITY_PER_LINE}
        aria-label={zh ? `增加一份：${label}` : `Agregar uno: ${label}`}
      >
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Whether the page has scrolled down to `element`, or past it. */
function useScrolledTo(element: HTMLElement | null): boolean {
  const [reached, setReached] = useState(false);
  useEffect(() => {
    if (!element) return;
    // Reports at once, and then each time the element crosses an edge of the
    // screen. Above the screen it has been passed, below it is still to come.
    const observer = new IntersectionObserver(([entry]) => {
      setReached(entry.isIntersecting || entry.boundingClientRect.top < 0);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return reached;
}

function OrderLines({ lines, className }: { lines: OrderLine[]; className?: string }) {
  return (
    <ul className={cn("space-y-1", className)}>
      {lines.map((line) => (
        <li key={`${line.combo}:${line.vegan}`} className="flex justify-between gap-3">
          <span>
            <Es>{formatLine(line)}</Es>
            <Zh>
              {line.quantity} × {lineNameZh(line)}
            </Zh>
          </span>
          <span className="shrink-0 tabular-nums">{formatPrice(orderTotal([line]))}</span>
        </li>
      ))}
    </ul>
  );
}

function OrderSummary({
  ref,
  lines,
  total,
}: {
  ref: (element: HTMLElement | null) => void;
  lines: OrderLine[];
  total: number;
}) {
  const lang = useLang();
  if (lines.length === 0) return null;
  return (
    <section
      ref={ref}
      aria-label={lang === "zh" ? "您的訂單" : "Tu pedido"}
      className="rounded-lg border border-[#7c6344]/15 bg-[#f7f1e2]/70 p-3 text-sm"
    >
      <OrderLines lines={lines} className={brandText} />
      <p
        className={cn(
          "mt-2 flex justify-between border-t border-[#7c6344]/15 pt-2 text-base font-bold",
          brandText,
        )}
      >
        <span>
          <Es>Total</Es>
          <Zh>總計</Zh>
        </span>
        <span className="tabular-nums">{formatPrice(total)}</span>
      </p>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-[#7c6344]">
        <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
        <span>
          <Es>Retiro en el local, {RESTAURANT_ADDRESS}.</Es>
          <Zh>到店取餐：{RESTAURANT_ADDRESS}</Zh>
        </span>
      </p>
    </section>
  );
}

/**
 * The running total, pinned to the bottom of the screen while the customer
 * is above the summary: the combos are at the top of a long form and the
 * summary at its end. It opens to show what the total adds up.
 */
function OrderBar({
  lines,
  total,
  shown,
}: {
  lines: OrderLine[];
  total: number;
  shown: boolean;
}) {
  const [open, setOpen] = useState(false);
  const lang = useLang();
  // Closed again each time it comes back.
  if (!shown && open) setOpen(false);

  // The browser scrolls a focused field just into view, which would be
  // under the bar.
  useEffect(() => {
    if (!shown) return;
    const root = document.documentElement;
    const previous = root.style.scrollPaddingBottom;
    root.style.scrollPaddingBottom = "5rem";
    return () => {
      root.style.scrollPaddingBottom = previous;
    };
  }, [shown]);

  const combos = lines.reduce((sum, line) => sum + line.quantity, 0);
  return (
    <div
      // Out of reach of the keyboard and of screen readers while it is away.
      inert={!shown}
      className={cn(
        // The same column as the page (`BookingPageShell`), so the bar lines
        // up with the cards.
        "pointer-events-none fixed inset-x-0 bottom-0 z-20 mx-auto max-w-2xl px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition duration-200 motion-reduce:transition-none sm:px-6",
        !shown && "translate-y-full opacity-0",
      )}
    >
      <section
        aria-label={lang === "zh" ? "目前的訂單" : "Tu pedido hasta ahora"}
        className="pointer-events-auto overflow-hidden rounded-xl bg-[#5a4830] text-white shadow-lg ring-1 ring-black/10"
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      >
        {open && (
          <div
            id="order-bar-lines"
            className="max-h-[50vh] overflow-y-auto border-b border-white/15 px-4 py-3 text-sm"
          >
            <OrderLines lines={lines} />
          </div>
        )}
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="order-bar-lines"
          className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-inset"
        >
          <span className="text-base font-semibold tabular-nums">
            <Es>
              {combos} {combos === 1 ? "combo" : "combos"}
            </Es>
            <Zh>{combos} 份套餐</Zh> · {formatPrice(total)}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-sm text-white/85">
            <Es>{open ? "Ocultar" : "Ver pedido"}</Es>
            <Zh>{open ? "收起" : "查看訂單"}</Zh>
            {open ? (
              <ChevronDown className="size-4" aria-hidden="true" />
            ) : (
              <ChevronUp className="size-4" aria-hidden="true" />
            )}
          </span>
        </button>
      </section>
    </div>
  );
}

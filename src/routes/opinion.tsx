import { useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useHydrated } from "@tanstack/react-router";
import { ArrowLeft, CheckCircle2, MessageCircle, ShoppingBag } from "lucide-react";

import { api } from "../../convex/_generated/api";
import {
  COMMENT_LIMIT,
  categories,
  keys,
  parseSource,
  services,
  type Answer,
} from "../../convex/lib/feedback";
import { normalizeWhatsappNumber } from "../../convex/lib/phone";
import { BookingPageLogo, BookingPageShell } from "@/components/booking-page";
import { Es, LangSwitch, Zh } from "@/components/lang";
import { cn } from "@/lib/utils";
import { useLang } from "@/lib/lang";
import { withTimeout } from "@/lib/with-timeout";
import { reportUnexpected } from "@/lib/monitoring";

export const Route = createFileRoute("/opinion")({
  head: () => ({
    meta: [
      { title: "Te escuchamos · Los Sabios" },
      {
        name: "description",
        content: "Contanos cómo te gustaría pedir online o dejá una idea para Los Sabios.",
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { origen?: Answer["source"] } =>
    search.origen ? { origen: parseSource(search.origen) } : {},
  component: Opinion,
});

const input =
  "mt-1.5 block w-full rounded-xl border border-[#7c6344]/30 bg-white/85 px-3 py-2.5 text-base font-normal outline-offset-2 focus:outline-[#36583e]";
const primary =
  "w-full rounded-full bg-[#5a4830] px-4 py-3 font-bold text-white hover:bg-[#473724] disabled:opacity-50";
const option =
  "flex cursor-pointer items-center gap-3 rounded-xl border border-[#7c6344]/25 bg-white/75 px-3 py-3 has-checked:border-[#36583e] has-checked:bg-[#edf3e8] has-checked:text-[#254631]";
const tab =
  "flex flex-1 items-center justify-center gap-2 border-b-2 border-transparent py-3 text-sm font-bold aria-pressed:border-[#36583e] aria-pressed:text-[#254631]";

function Opinion() {
  const lang = useLang();
  const { origen = "direct" } = Route.useSearch();
  const [sent, setSent] = useState(false);
  return (
    <BookingPageShell lang={lang === "zh" ? "zh-Hant" : "es"}>
      <div className="mx-auto max-w-xl text-[#5a4830]">
        <div className="mb-5 flex items-center justify-between">
          <Link to="/menu" className="flex items-center gap-2 text-sm font-medium hover:underline">
            <ArrowLeft className="size-4" />
            <Es>Volver al menú</Es>
            <Zh>返回菜單</Zh>
          </Link>
          <LangSwitch />
        </div>
        <header className="mb-6 text-center">
          <BookingPageLogo />
          <h1 className="text-3xl font-bold tracking-tight">
            <Es>Te escuchamos</Es>
            <Zh>我們想聽聽你的意見</Zh>
          </h1>
        </header>
        <div className="ph-no-capture ph-mask rounded-3xl border border-[#7c6344]/15 bg-[#fffaf0]/95 p-5 shadow-lg sm:p-7">
          {sent ? <LaunchSignup /> : <FeedbackForm source={origen} onSent={() => setSent(true)} />}
        </div>
      </div>
    </BookingPageShell>
  );
}

function useSubmission() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function save(send: () => Promise<unknown>, success: () => void) {
    if (pending) return;
    setPending(true);
    setError(false);
    try {
      await withTimeout(send(), 12000);
      success();
    } catch (err) {
      reportUnexpected(err);
      setError(true);
    } finally {
      setPending(false);
    }
  }
  const failure = error && (
    <p role="alert" className="text-sm text-red-800">
      <Es>No pudimos confirmar el envío. Revisá tu conexión y volvé a intentar en un minuto.</Es>
      <Zh>無法確認是否送出。請檢查網路連線，稍後再試。</Zh>
    </p>
  );
  return { save, pending, failure };
}

function FeedbackForm({ source, onSent }: { source: Answer["source"]; onSent: () => void }) {
  const { convexClient } = Route.useRouteContext();
  const { save, pending, failure } = useSubmission();
  // The prerendered page has no query string. Apply the table QR default after hydration.
  const hydrated = useHydrated();
  const [choice, setChoice] = useState<boolean>();
  const ideas = choice ?? (hydrated && source === "mesa");
  const [service, setService] = useState<Answer["service"]>();
  const [selected, setSelected] = useState<Answer["categories"]>([]);
  const [comment, setComment] = useState("");
  const [notes, setNotes] = useState("");
  const last = useRef<{ body: string; id: string } | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const answer: Answer = ideas
      ? { source, categories: selected, comment: comment.trim() || undefined }
      : { source, categories: [], service, comment: notes.trim() || undefined };
    const body = JSON.stringify(answer);
    if (last.current?.body !== body) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      last.current = {
        body,
        id: Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""),
      };
    }
    const requestId = last.current.id;
    void save(() => convexClient.mutation(api.feedback.submit, { ...answer, requestId }), onSent);
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={pending} className="min-w-0 space-y-5 accent-[#36583e]">
        <div className="flex border-b border-[#7c6344]/20">
          <button
            type="button"
            className={tab}
            aria-pressed={!ideas}
            onClick={() => setChoice(false)}
          >
            <ShoppingBag className="size-4" />
            <Es>Pedidos online</Es>
            <Zh>線上訂餐</Zh>
          </button>
          <button
            type="button"
            className={tab}
            aria-pressed={ideas}
            onClick={() => setChoice(true)}
          >
            <MessageCircle className="size-4" />
            <Es>Dejar una idea</Es>
            <Zh>提供建議</Zh>
          </button>
        </div>
        {ideas ? (
          <fieldset>
            <legend className="mb-2 text-lg font-bold">
              <Es>¿Qué te gustaría que sumemos o mejoremos?</Es>
              <Zh>希望我們增加或改善哪些項目？</Zh>
            </legend>
            <p className="mb-3 text-sm">
              <Es>Elegí una o más opciones o escribí tu idea.</Es>
              <Zh>可以複選，也可以直接寫下想法。</Zh>
            </p>
            <div className="flex flex-wrap gap-2">
              {keys(categories).map((key) => (
                <label key={key} className={cn(option, "rounded-full py-2 text-sm")}>
                  <input
                    type="checkbox"
                    checked={selected.includes(key)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? [...selected, key]
                          : selected.filter((item) => item !== key),
                      )
                    }
                  />
                  <Es>{categories[key][0]}</Es>
                  <Zh>{categories[key][1]}</Zh>
                </label>
              ))}
            </div>
            <label className="mt-4 block font-semibold">
              <Es>Tu idea</Es>
              <Zh>你的建議</Zh>
              <textarea
                className={input}
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={COMMENT_LIMIT}
              />
            </label>
            <p className="mt-3 text-sm">
              <Es>No hace falta que te identifiques. Evitá incluir datos personales.</Es>
              <Zh>不需具名，請勿填寫個人資料。</Zh>
            </p>
          </fieldset>
        ) : (
          <fieldset className="space-y-2">
            <legend className="mb-3 text-lg font-bold">
              <Es>Si pudieras pedir online todo el año, ¿qué opción usarías?</Es>
              <Zh>如果 Los Sabios 全年都能線上訂餐，你會選哪一種方式？</Zh>
            </legend>
            {keys(services).map((key) => (
              <label key={key} className={option}>
                <input
                  className="size-4"
                  type="radio"
                  name="service"
                  required
                  checked={service === key}
                  onChange={() => setService(key)}
                />
                <Es>{services[key][0]}</Es>
                <Zh>{services[key][1]}</Zh>
              </label>
            ))}
            <label className="mt-4 block font-semibold">
              <Es>¿Querés agregar algo? (opcional)</Es>
              <Zh>還有什麼想說的嗎？（選填）</Zh>
              <textarea
                className={input}
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={COMMENT_LIMIT}
              />
            </label>
          </fieldset>
        )}
        {failure}
        <button
          className={primary}
          disabled={pending || (ideas ? !selected.length && !comment.trim() : !service)}
        >
          {pending ? (
            <>
              <Es>Enviando…</Es>
              <Zh>傳送中…</Zh>
            </>
          ) : (
            <>
              <Es>Enviar opinión</Es>
              <Zh>送出意見</Zh>
            </>
          )}
        </button>
      </fieldset>
    </form>
  );
}

function focusHeading(heading: HTMLHeadingElement | null) {
  heading?.focus();
}

function LaunchSignup() {
  const { convexClient } = Route.useRouteContext();
  const language = useLang();
  const { save, pending, failure } = useSubmission();
  const [joined, setJoined] = useState(false);
  const [invalid, setInvalid] = useState("");
  const [consent, setConsent] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!consent) return;
    const phone = String(new FormData(event.currentTarget).get("phone"));
    const number = normalizeWhatsappNumber(phone);
    if (!number.ok) return setInvalid(number.error);
    void save(
      () => convexClient.mutation(api.feedback.subscribe, { phone, consent: true, language }),
      () => setJoined(true),
    );
  }
  return (
    <div className="space-y-5">
      <h2
        tabIndex={-1}
        ref={focusHeading}
        className="flex items-center gap-3 text-xl font-bold text-[#36583e]"
        role="status"
      >
        <CheckCircle2 className="shrink-0" />
        <Es>¡Gracias! Ya recibimos tu opinión.</Es>
        <Zh>謝謝！我們已收到你的意見。</Zh>
      </h2>
      {!joined && (
        <form onSubmit={submit}>
          <fieldset disabled={pending} className="space-y-4">
            <legend className="mb-2 text-lg font-bold">
              <Es>¿Te avisamos cuando lancemos los pedidos online?</Es>
              <Zh>想在開放線上訂餐時收到通知嗎？</Zh>
            </legend>
            <p className="text-sm">
              <Es>Es opcional. Guardamos tu número por separado, sin vincularlo con tu opinión.</Es>
              <Zh>可自由選擇是否加入。手機號碼會分開儲存，不會與意見連結。</Zh>
            </p>
            <label className="block font-semibold">
              WhatsApp
              <input
                type="tel"
                autoComplete="tel"
                name="phone"
                className={input}
                required
                maxLength={40}
                placeholder="11 1234-5678"
                aria-invalid={!!invalid}
                onChange={() => setInvalid("")}
              />
            </label>
            {invalid && (
              <p role="alert" className="text-sm text-red-800">
                <Es>{invalid}</Es>
                <Zh>請確認手機號碼並包含區碼或國碼。</Zh>
              </p>
            )}
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0 accent-[#36583e]"
                required
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              <Es>
                Acepto recibir un único mensaje de Los Sabios por WhatsApp cuando se habiliten los
                pedidos online.
              </Es>
              <Zh>我同意在開放線上訂餐時，透過 WhatsApp 收到 Los Sabios 的一次通知。</Zh>
            </label>
            {failure}
            <button className={primary} disabled={pending || !consent}>
              {pending ? (
                <>
                  <Es>Guardando…</Es>
                  <Zh>儲存中…</Zh>
                </>
              ) : (
                <>
                  <Es>Quiero recibir el aviso</Es>
                  <Zh>我要收到通知</Zh>
                </>
              )}
            </button>
          </fieldset>
        </form>
      )}
      {joined && (
        <>
          <p role="status">
            <Es>¡Listo! Te avisaremos por WhatsApp cuando abramos los pedidos online.</Es>
            <Zh>已加入通知名單，開放線上訂餐時會透過 WhatsApp 通知你。</Zh>
          </p>
          <Link to="/menu" className={primary + " block text-center"}>
            <Es>Ver el menú</Es>
            <Zh>查看菜單</Zh>
          </Link>
        </>
      )}
    </div>
  );
}

# Los Sabios

The website and staff tools for Los Sabios, a restaurant in Buenos Aires.
Guests can browse the menu, reserve a table and order Christmas take-away.
Staff manage the menu, bookings, closures and orders in `/admin`.

Built with TanStack Start, React, Tailwind CSS, Convex and Clerk.

## Getting started

Use Node.js 26 and pnpm 10. If you use nvm, run `nvm install` in the project
root. You can run the same checks as CI without any service credentials.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
```

To run the site, follow [Setting up Convex and Clerk](#setting-up-convex-and-clerk)
with your own development accounts. Use [`.env.example`](.env.example) as a
reference for `.env.local`. Run `pnpm dev` for development and `pnpm build`
for a production build.

- [Reservations and WhatsApp](#reservations-with-whatsapp-confirmation)
- [Menu and notices](#the-menu-and-the-notices)
- [Christmas orders](#christmas-take-away-orders) and [Mercado Pago](#setting-up-mercado-pago)
- [Deployment](#deploy-vercel) and [monitoring](#monitoring)
- [License and credits](#license-and-credits)

## Contributing

Start from `origin/dev` and target `dev` in pull requests. Run the checks
above before submitting changes.

Use fictional customer details and test accounts. Keep credentials, database
exports, private order and cancellation links, and screenshots with customer
data out of commits, issues and pull requests. Treat all `VITE_` variables as
public. For a private security report, use GitHub's **Report a vulnerability**
option when available.

If you deploy a fork, replace the restaurant's branding, address, map links,
WhatsApp number and domain. Check the fixed links in the WhatsApp templates
and the payment return URL before sending messages or taking payments.

## Reservations with WhatsApp confirmation

`/reserva` books the table directly. The booking is stored in Convex
(`reservations` table), the customer sees a confirmation right away, and a
WhatsApp confirmation is sent from the restaurant's own number
through [YCloud](https://www.ycloud.com) (WhatsApp Business App Coexistence,
so the number keeps working in the WhatsApp Business app on the phone).
Once a date is selected, the form waits for availability before offering
times. After 15 seconds guests can ask about that date on WhatsApp while
the check continues. If the check fails, they can retry or use the same
link. The server checks the service again when saving the booking.

```
form ──► reservations.create (Convex mutation: validate incl. /admin closures, rate-limit, save)
             └─► whatsapp.sendConfirmation (action: YCloud template, retries)
YCloud ──► POST <CONVEX_SITE_URL>/webhooks/ycloud (http.ts: verify signature,
             update delivery status; the confirmation screen updates live)
"Cancelar reserva" button ──► /reserva/cancelar/<token> (page: "Cancelar
             reserva" / "Mantener reserva") ──► reservations.cancelWithLink
```

| File | What it does |
| --- | --- |
| `convex/lib/reservationRules.ts` | Dates, party size and validation, shared by the form and the backend. The schedule comes from `src/lib/booking.ts` and closures from /admin (`bookingClosures`). |
| `convex/lib/phone.ts` | Turns "011 15 2884-5383" and friends into `+5491128845383`. |
| `convex/lib/confirmationTemplate.ts` | Text of the WhatsApp templates: `confirmacion_reserva_v2`, and `confirmacion_reserva_notas_v2` for bookings with notes. Both end with the "Cancelar reserva" button. |
| `convex/lib/cancelLink.ts` | The cancel link's address, its token, and until when it can cancel. |
| `src/routes/reserva_.cancelar.$token.tsx` | /reserva/cancelar/&lt;token&gt;, where the button leads: the booking, with **Cancelar reserva** and **Mantener reserva**. |
| `convex/reservations.ts` | `create` mutation, live `confirmation` query, the cancel page's `cancelLink` / `cancelWithLink`, and the admin's `listUpcoming` / `listForDay` / `add` / `setStatus` / `setConfirmationResolved` / `remove`. |
| `src/routes/admin._authed._admin.index.tsx` | /admin, the admin's home: every booking ahead (or one day's, `?dia=`), failed confirmations, add, cancel, delete. |
| `convex/whatsapp.ts` | Sends the right template, retries, applies status updates. |
| `convex/http.ts` | YCloud webhook endpoint. |
| `convex/ycloudSetup.ts` | One-shot setup: checks the number, submits the templates, registers the webhook. |

When the customer leaves notes, the confirmation repeats them (`Notas: …`), so
they know the notes were saved with the booking. WhatsApp doesn't accept empty
template variables, so bookings without notes get the template without that
line.

Staff see every booking from today on in **/admin**: a summary of each day's
people and bookings per service, then each day's bookings, with the WhatsApp
status of each confirmation. **Por día** shows any single day, past ones
included. Every confirmation also appears in the WhatsApp Business
app, in the chat with the customer, and their replies arrive there as usual.

When an automatic confirmation fails, both views show the reason above the
bookings. **Escribirle por WhatsApp** opens a draft. Once staff have handled
it, **Quitar de pendientes** clears that warning for the restaurant. The
booking stays confirmed and keeps its original delivery result. **Deshacer**
is available briefly above the list and remains in the booking details.
A repeat submission has its own confirmation and can raise a fresh warning.

To change a booking, customers reply in that chat; their number identifies
the booking. To cancel, they can also tap **Cancelar reserva** under the
confirmation, at any time until the end of the booking's day:
- The button opens `/reserva/cancelar/<token>`. The token is 256 random bits,
  made when the confirmation is first sent and stored on the booking, so only
  whoever got the WhatsApp has it. Meta's template review rejected a version
  with a code in the text, most likely because it looked like a one-time
  password; the token is only in the button's link.
- Opening the link cancels nothing (apps and link scanners open links on
  their own): the page shows the booking with two buttons, **Cancelar
  reserva** and **Mantener reserva**, and only the first one cancels.
- A customer cancellation sends no message. Staff see it in /admin as "La
  canceló el cliente", and can restore it.
- The page never shows the notes, keeps itself out of search engines and of
  the `Referer` header, and Vercel Analytics records it without the token.

Staff cancel in the admin when a customer asks in the chat. A cancelled
booking can be restored, or deleted for good (`reservations.remove` only
deletes cancelled ones, so a slip can't delete a live booking); its link
then says it isn't valid.
Submitting the same phone, date and time again is saved as a repeat of the
first booking (and re-sends the confirmation, with its own link); the admin
shows one booking with the latest details and lists the earlier submissions
under it. Any of the links cancels the whole booking.

Bookings taken over the phone or WhatsApp are added with **Agregar reserva**
(`reservations.add`). The staff already talked to the customer, so the online
limits don't apply: they can book a service closed in **Cierres**, fewer than
4 people (up to 100) and up to a year ahead. Past slots are refused, as are
Tuesdays at Los Sabios. The WhatsApp number is optional. Entering one prevents
duplicate bookings at the same restaurant, day and time. Restaurants with
WhatsApp enabled also show an unchecked box to send a confirmation.
The confirmation never includes staff notes. The admin marks
these bookings as added by the staff.

### Local development

`pnpm dev` (see *Setting up Convex and Clerk* below; the Convex deployment
needs `CLERK_FRONTEND_API_URL` and an initialized primary restaurant for
the original public pages). A local dev deployment sends no WhatsApp messages, since each one is
paid: the booking or order is saved and the confirmation screen says the
WhatsApp could not be delivered. To test real messages, run
`npx convex env set WHATSAPP_SEND on` (and `npx convex env remove
WHATSAPP_SEND` after). Setting up templates works either way. `pnpm test` runs
the unit tests in `src/` and `tests/`, and `pnpm typecheck` type-checks the app
and the Convex functions.

`vite dev` gzips the modules it serves and leaves the dependencies' source
maps as separate files (`vite.config.ts`), so a page opened from another
device (a phone over Tailscale, say) downloads about 2 MB instead of 17 MB
before it responds. The browser's DevTools still find those maps.

### Going live

Save the site in **Sitio**, then open **Integraciones** in the restaurant's
admin panel. Register the displayed webhook in YCloud for
`whatsapp.message.updated` and save the API key, webhook signing secret,
connected sender number, language and approved template names. Complete
the pair with and without notes for each service you use. The page shows
the variables and button URLs for each pair. Use the restaurant's own name
and address in the templates. Test a booking with and without notes and
try the cancellation button. A domain change requires updating approved
template links in YCloud.

For Los Sabios only, `ycloudSetup:run` uses the saved credentials to check
the original sender and submit the built-in templates. Review its output
and wait for approval before enabling confirmations. The platform-wide
`WHATSAPP_SEND=off` pauses all sends. Local deployments require an explicit
`WHATSAPP_SEND=on` to send real messages.

Abuse limits (in `convex/reservations.ts`): 3 bookings per phone number per
24 h and 40 bookings per hour overall; above that the form asks the customer
to write on WhatsApp.

## The menu and the notices

The staff change what `/menu` shows in **Menú** (`/admin/menu`) and the
notices at the top of the public pages in **Avisos** (`/admin/avisos`),
without a deploy. Both live in Convex.

### The menu

`/admin/menu` edits the whole menu: the buffet's price for each service of
each weekday (by the kilo, all you can eat with an optional take-away price
by the kilo, or closed), the ramen, the planchas and the drinks with their
flavors. Anything can be marked **Agotado**: `/menu` keeps it, crossed out,
so customers know it exists. A section left empty disappears from the page.

The five category tabs show one list at a time. Search filters the entire
draft in the browser, including flavors, Chinese names and buffet days.
Words can match across a drink and its flavor. Case and accents are ignored.
The **Disponible** switch changes availability directly. Tap an item to
edit it, then **Listo** to apply the changes to the draft. Switching tabs or
clearing the search keeps the changes.

Drag the six dots on the left of a dish or drink to reorder its category.
Open a drink to move its flavors the same way. To move without dragging,
tap the dots on one row and then on the destination row, or focus the dots
and use the up and down arrow keys. Search results and buffet days have no
drag handles.

**Guardar menú** saves the whole draft, including the order (`menu.save`).
Each save names the version it was edited from. If someone else has already
saved a newer version, the second editor is asked to discard their changes
and redo them.

**Flavor photos.** The staff upload a flavor's photo with **Subir foto**
under **Foto y nombre en chino** in the flavor editor. **Cambiar foto**
replaces it and **Quitar foto** leaves the flavor without one. The
page shows the photo itself and never a name for it.

The browser shrinks the photo to 640 pixels on its longest side, as WebP
(JPEG where the browser can't encode WebP; some 50 KB), then uploads it
straight to Vercel Blob with a token from the app server
(`src/server/functions.ts`, rules in `src/server/menu-photos.ts`), which
only issues tokens to the restaurant's staff, for a random name under
`menu/`. The photo goes into the menu as its Blob URL, like any other
change: `/menu` shows it once the menu is saved, and `menu.save` only takes
URLs of public Blob stores under `menu/` (`isUploadedPhoto`), so the menu
never shows another site's image. **Listo** waits for the upload.
Canceling the editor aborts a pending upload and removes a newly uploaded
photo without touching earlier edits.

Before the staff could upload, a flavor's photo was picked from the files in
`public/drinks`, and the menu as it was in code (`DEFAULT_MENU`) and the
menus saved back then still point at them (`/drinks/okf-uva.webp`). Those
files stay, and `menu.save` still accepts their paths, listed in
`DRINK_PHOTOS` (`convex/lib/menu.ts`): such a flavor shows its photo as
before, until the staff upload another or remove it. No photo is added to
that folder or that list any more.

Each flavor's row shows its photo at its left, large enough to tell which
one it is, and clicking the photo opens it larger with the flavor's name:
that is how the staff notice a flavor with the wrong photo.

After a save, the browser asks the app server to delete the uploaded photos
it left out (the ones it replaced or removed); after a discard, the ones
uploaded for the discarded changes. The server reads the saved menu first
and never deletes a photo it shows, nor a file of `public/drinks`. A photo
uploaded and then left behind (the tab closed before saving) stays in the
store; each takes some 50 KB.

Uploads need `BLOB_READ_WRITE_TOKEN` (see *Deploy (Vercel)*); without it,
**Subir foto** answers that uploading isn't set up, and the photos the menu
already has still show. Every deployment with the token uses the same store,
each in its own folder: `menu/production/`, `menu/preview/` and `menu/dev/`
(local dev servers). New photos go into a subfolder per Clerk organization.
Staff can only delete photos for their restaurant and environment. Earlier
photos without an organization folder belong to Los Sabios.

Until someone saves the menu, a deployment shows `DEFAULT_MENU`, the menu
as it was in code (December 2026). Production keeps showing the same menu
when this ships, and a new local deployment or a preview isn't empty.

**How a save reaches `/menu`, without a deploy.** On Vercel, `/menu` is
an ISR page (Incremental Static Regeneration, `src/lib/isr.ts`): it isn't
prerendered at build time; the server renders it when it is first asked
for, its loader reading `menu.get` through Convex's HTTP client, and Vercel
keeps that HTML and serves it to every visitor, like a static file. Each
`menu.save` schedules `menu.renderPage`, which sends `HEAD <SITE_URL>/menu`
with `x-prerender-revalidate: <ISR_BYPASS_TOKEN>`: Vercel renders the page
again in the background, and serves the new HTML a few seconds after the
save. The HTML also expires after an hour, in case that request got lost.
On top of that, the menu goes into the page's dehydrated query cache, and
once the page loads the same query subscribes over Convex's WebSocket, so a
page left open during a save changes at once.

Vercel keeps one copy for everyone, so the page must not depend on who asks
for it: it reads nothing from the request, the language is picked in the
browser, and `src/start.ts` keeps Clerk out of these requests (for a
signed-in admin, Clerk would answer with a redirect, and Vercel would keep
that instead of the page). The query string is ignored, so `?fbclid=…` links
don't each get a copy of their own. Without `ISR_BYPASS_TOKEN` (local,
previews) nothing asks Vercel to render the page again; the hourly
expiration and the live query still bring the new menu. Other hosts and
`vite dev` render `/menu` on every request.

| File | What it does |
| --- | --- |
| `convex/lib/menu.ts` | The menu's shape (also its schema), `DEFAULT_MENU`, the photos, prices as the menu writes them, and what a save may contain. |
| `convex/menu.ts` | `get` (public, what /menu shows), the admin's `forStaff` / `save`, and `renderPage`, which has Vercel render /menu again after a save. |
| `src/routes/menu.tsx` | /menu. |
| `src/lib/isr.ts` | The ISR pages; `vite.config.ts` configures them for Vercel. |
| `src/routes/admin._authed._admin.menu.tsx` | /admin/menu. |
| `src/components/menu-browser.tsx`, `src/components/menu-item-editor.tsx` | Category tabs, search results and single-item editing. |
| `src/components/menu-order.tsx` | Reordering dishes, drinks and flavors within their lists. |
| `src/lib/menu-items.ts` | Search and update menu entries by draft key. |
| `src/lib/menu-draft.ts` | The menu as /admin/menu edits it: prices as typed, a key per row. |
| `src/server/menu-photos.ts` | Where a flavor's uploaded photo goes in Vercel Blob, and which photos may be deleted; `src/server/functions.ts` has the server functions. |
| `src/lib/menu-photo-upload.ts`, `src/lib/image.ts` | Shrinking a photo in the browser and uploading it to Vercel Blob. |

### Notices

**Cierres y avisos** has two tabs. **Cierres** (`/admin/cierres`) manages
availability. Select **Informar a los clientes en el sitio web** and
**Guardar y preparar aviso** to save a closure and review a draft in
**Avisos** (`/admin/avisos`). **Crear aviso** opens the same editor for
an existing closure. Vacation drafts start as popups and other drafts
start as banners. The draft uses the dates, service and reason only.
Staff must publish it explicitly. Canceling leaves the closure in place.

Selecting part of a saved closure edits just those days. **Editar cierre
completo** expands the selection to the full period. **Cambiar estas
fechas por otras** below the note lets staff replace the selected dates
and see which days will return to regular hours before saving.

For an ongoing vacation, **Varios días** and **Cambiar fechas** accept
the actual start date, including a past date. The range must still cover
today or a future date and fit within 90 calendar days. At Los Sabios,
staff can select a Tuesday as either endpoint or as a single day.
**Cierres** and **Avisos** keep the inclusive dates through the last day.
The **Reservas** preview and the guest booking form show both dates,
even when guests choose a day partway through an ongoing closure.
Tuesdays stay closed for reservations even after a closure is removed.
Bookable dates and upcoming reservations still start today.

Below the calendar, **Próximos cierres** includes ongoing and scheduled
closures. Choose **Cierres anteriores** to review completed closures,
newest first, with their dates, services, reasons and internal notes.
Use **Ver más cierres** for older records.

Choose **Eliminar** and confirm **Mover a la papelera** to hide a completed
closure from the history, calendar and reservation day view. The database
keeps the original days and notes. It also records who removed the closure
and when.

**Ver papelera → Restaurar** brings the whole period back unless it would
conflict with a newer closure. Neither action changes reservations or
published notices. If staff delete a linked notice while the closure is in
the trash, restoring the closure won't recreate the notice or its link.

If only the first days of a vacation were saved and those days have
passed, choose **Varios días** and select the full period in the calendar.
An extension must include the whole earlier closure and match its service,
reason and internal note. If the rest of the vacation has a linked notice,
the earlier days can join it unless they already belong to a different
notice. Review the suggested dates before updating the public message.

**Avisos** also supports independent announcements. Publishing from a
closure links that notice to its saved days. Overlapping dates alone
never create a link. A change to the dates, reason or service flags the
linked notice for review and leaves the public text alone. **Cambiar
fechas** moves the selected days together and rejects conflicts. Removing
linked days offers a choice to keep or remove the notice. Removing a
notice alone never changes availability.

If someone changes the notice or a linked closure while it is open, the
editor keeps the draft visible and blocks the older save. Copy any wording to keep,
then choose **Cargar última versión** to edit the latest saved notice.

- **Banner** is the default for new and existing notices. Scheduled promos
  come first, followed by banners in order of expiry. Visitors can expand
  the first two rows to see any others. Phones can show shorter text.
  Closing a banner hides it through its last day.
- **Ventana emergente** shows the full message, including on phones.
  Simultaneous messages share one dialog. Closing it hides those messages
  for the rest of the restaurant's day. Switching a banner to a popup
  reaches visitors who already closed the banner.
- **Mantener un indicador después de cerrar el aviso** adds a button
  under the page title after a visitor closes either format. Set its
  label, dot color and inclusive dates within the notice period. In
  **Cierres**, the selected dates, reason and service suggest defaults.
  Staff can announce a vacation early and show “Cerrado por vacaciones”
  only during the closure. The button opens the full message without
  changing when the notice automatically appears again.

Both formats can be previewed before saving. Public pages follow
`notices.current` live and check each visitor's dismissal cookies in
the browser, keeping notices out of prerendered HTML.

| File | What it does |
| --- | --- |
| `convex/lib/notices.ts` | What a notice may say and when. |
| `convex/notices.ts` | `current` (public), and the admin's `list` / `save` / `remove`. |
| `src/components/admin-notices.tsx` | Notice editor and previews in the Avisos tab. |
| `src/lib/closure-announcement.ts` | Suggested messages and indicators for linked closures. |
| `convex/lib/closureNotices.ts` | Resolves active links and detaches deleted notices. |
| `src/components/promo-banner.tsx` | Shows promos and live staff notices together. |

## Christmas take-away orders

`/navidad` takes orders of the Christmas menu to pick up at the restaurant:
three combos (sushi, the Taiwanese menu and a picada), each also in a vegan
version at the same price. Orders are taken through Monday 21/12 and all
are picked up on Thursday 24/12, every half hour from 15:00 to 17:00 (the
restaurant closes at 15:00 that day; someone stays to hand them out). In
/admin the staff can give an order any day and time they agree with the
customer. Until 6/12 the slots started at 11:30; orders placed before then
keep their time.
Customers pay with Mercado Pago (Checkout Pro, through its Orders API).

The form is three steps, one screen each: the combos, then the pickup time
and the customer's details, then the order to look over and pay. The step is
in the address (`?paso=datos`, `?paso=pago`), so the browser's back button
goes one step back, and each step is checked before the next one opens. What
was typed lives in the page: after a reload, or from a link to a later step,
the form starts over at the first one.

The page is in Spanish and, for Chinese readers, in Traditional Chinese,
one language at a time. Which one is decided in this order: `?lang=zh` or
`?lang=es` in the address, the visitor's own choice with the switch on the
page, the browser's languages, and Spanish (`src/lib/lang.ts`). The order's
page and the rest of the site are in Spanish only.

An order placed through 13/12 gets a 2x1 voucher as a gift. A banner on the
other public pages and a notice on `/navidad` announce it until the end of
13/12 (`src/components/promos/`); from then until orders close the banner
gives the last day to order. Closing the banner hides it for the rest of the
day only, and `/menu` keeps a link to `/navidad` until orders close
(`NavidadLink`; a script in the page's head hides it after that,
`src/lib/christmas-season.ts`). In `/admin/navidad`, active orders placed
before the cutoff show a **Voucher 2x1** badge beside the payment status,
even with the details closed.

```
form ──► christmasOrders.place (action: validate, save, open the checkout)
   └─ Mercado Pago ──► checkout ──► back to /navidad/pedido/<token>
                                      └─► christmasOrders.confirmReturn
          Mercado Pago ──► POST <CONVEX_SITE_URL>/webhooks/mercadopago
                            (http.ts: check signature, fetch the checkout)
staff ──► /admin/navidad: what to prepare per day, picked up, change the
          pickup, send an unpaid order its payment link, add an order
          taken on WhatsApp (christmasOrders.add), payment received
          outside Mercado Pago, cancel, delete a cancelled one
WhatsApp (christmasWhatsapp.ts, through YCloud like the bookings), one
paid message per order:
   Mercado Pago approved ──► "Pedido confirmado"
   staff order added, or its payment marked received ──► /admin opens the
      customer's chat with the message typed; the staff send it (free, no
      template)
```

The **Cocina** view at `/admin/navidad?vista=cocina` breaks down each day's
**Para preparar** totals by pickup time, combo and version. Marking an order as
picked up removes its quantities from the table. **Pedidos** shows the
individual orders and pickup controls. Under **Exportar CSV**, choose
**Todos los pedidos** or a single menu. Each file has one row per matching
order, sorted by pickup, with pickup time, customer details, quantities by
version, notes, vouchers, totals, payment method and payment status. The
exports include unpaid, cancelled and collected orders. Check **Pedidos**
for the pickup date and order status before using the file for preparation.

A mixed order appears in each applicable menu file. Sum **Subtotal del menú
(ARS)** for that menu alone. **Total del pedido (ARS)** covers the whole
order. If current prices no longer match a mixed order's recorded total,
the menu subtotal is blank.

Customers pay on the page with Mercado Pago only. One who didn't finish
paying is listed in their pickup day's card, in a block above the pickup
times ("N pedidos sin pagar en Mercado Pago") and out of what the kitchen
prepares, with **Enviar link de pago**, which opens their WhatsApp chat
with a reminder and the link typed, and **Copiar link**. The link is the order's page: its "Pagar con Mercado
Pago" opens a checkout that can still be paid (the open one, or a new one
once that ended), so the link keeps working after a rejected card, where
Mercado Pago's own link wouldn't. /admin only gets the link (and the
order's token in it) while the order waits for its payment and its pickup
is more than 10 minutes away, as the page needs to open a checkout. Past
that, the staff move the pickup first.

A customer who'd rather pay by transfer or in cash (they don't have Mercado
Pago, say) agrees it on WhatsApp, and the staff mark the order paid with
**Marcar como pagado** when the money arrives
(`christmasOrders.setTransferPaid`). It moves to the orders to prepare, as
paid outside Mercado Pago, and /admin offers the chat with the confirmation
typed, as for the orders the staff add. Its open checkout is ended at
Mercado Pago, so it can't be paid there as well from a link or tab left
open, and the order's page no longer offers to pay. A payment already under
way there still reaches the order, which /admin then shows as paid twice.
"Marcar como no pagado" puts it back among its day's unpaid orders.

Customers who can't order on the page (older ones, say) order on WhatsApp,
and the staff add the order with **Agregar pedido** (`christmasOrders.add`).
As for the bookings the staff add, the online limits don't apply: up to 100
of each combo and version, any pickup day and time (a Tuesday too, from
now up to a year ahead), after orders close too, and no rate limit. These orders are paid outside
Mercado Pago, as agreed in the chat (a transfer, cash…): no checkout, no
payment link, and the staff mark the payment with **Recibí el pago** when
it arrives (or tick "Ya recibí el pago" when adding it). Unpaid, they're
already among the orders to prepare, with "Falta el pago". Adding one sends
nothing; /admin offers the customer's chat with a summary of the order
typed, so they can check it, and "Recibí el pago" offers it with the
confirmation typed. /admin says which orders the staff added.

In the data, these orders, and those placed on the page and marked paid,
have `paymentMethod: "transfer"` and `transferPaidAt`: the names are from
the staff's old way to move an order off Mercado Pago, "Pasar a
transferencia", gone since December 2026. Orders moved then are handled the
same way. The order's page, if the customer gets
it, says the payment is due and still lets them pay with Mercado Pago
instead.

A *checkout* here is what Mercado Pago's Orders API calls an order
(`POST /v1/orders`): the page a customer is sent to, which takes one
payment. Its status (`created`, `processing`, `processed`, `failed`,
`refunded`, `canceled`, `expired`, `charged_back`) is what says whether the
order is paid.

Neither the webhook nor the customer's return is trusted: both only say
which checkout to look at, and its status, amount and order always come from
Mercado Pago's API with the restaurant's credentials. The return covers the
customer who comes back (and deployments Mercado Pago can't notify, like a
local dev server); the webhook covers the one who closes the tab, payments
approved later and refunds.

Each order has at most one open checkout, expiring at its pickup, and keeps
what Mercado Pago said of every checkout it had. Before sending a customer
back to a checkout made earlier, the backend asks Mercado Pago for it: one
that ended there (a rejected payment, its expiry) is replaced by a new one,
and one that was paid marks the order instead of charging again.
Cancelling an order, or moving its pickup, drops its open checkout and ends
it in Mercado Pago right after, from a background action, so a tab left
open soon can't pay it twice or past its pickup; paying online again makes
a new one. Until that call goes through, the old link still works. A
checkout made while the order changed (two tabs, or a
cancellation mid-way) is ended instead of stored. "Recibí el pago" only
appears on orders paid outside Mercado Pago. Mercado Pago refuses to end a checkout
where a payment was made or tried; it is then looked up, so the payment is
on the order at once. If ending a checkout fails (Mercado Pago down, after
retries), a payment made there still reaches the order and /admin says it
was paid twice. That's also why orders are never deleted from the
database: a payment made before its checkout ended can arrive later, and
needs its order to be returned. **Borrar** on a cancelled order only takes
it off /admin/navidad (`deletedAt`), and only once the restaurant holds none
of the customer's money (nothing paid, or returned); if a payment does turn
up, the order is listed again until it's returned.

Cancelling an order returns nothing by itself. When the order has a
Mercado Pago payment, /admin's question before cancelling offers **Cancelar
y devolver el pago** next to **Cancelar sin devolver**, and a cancelled
order that is still paid has **Devolver el pago**
(`christmasOrders.refundPayment`, which cancels the order if it's still
on). The refund is a whole one, of every paid checkout of the order
(`POST /v1/orders/{id}/refund` with no body), made from a background action
with retries; the checkout is then looked up, so the order says "Pago
devuelto" without waiting for the webhook. The order keeps who asked and
how it went (`refund`): if Mercado Pago refuses (no balance in the account,
more than 180 days since the payment, test credentials, which can't
refund), /admin says so and the staff return it from Mercado Pago. Each
send first takes hold of the request (`beginRefund`), which it only gets
for an order still cancelled; while it holds it, the order can't be
restored nor the refund asked for again, so money never goes back for an
order that is on again. The hold lasts five minutes at most, and a send
stops asking a minute before that, leaving the rest to a retry. Restoring
an order whose refund waits for a retry drops the retry. A
payment made outside Mercado Pago, or one partly returned already, is
theirs to return.

Sending the form again after a timeout, unchanged and without reloading the
page, doesn't place a second order: the form gives each order as typed an
id, and the backend answers a repeat (for 24 h) with the order it already
saved. Reloading, or changing anything, makes it a new order. "Agregar
pedido" does the same, for a save whose answer was lost.

| File | What it does |
| --- | --- |
| `convex/lib/christmasMenu.ts` | The combos, prices and contents, and what an order may contain. |
| `convex/lib/christmasPickup.ts` | The pickup day and the customers' slots, the last day to order, and the staff's rules for setting a pickup. The closures from /admin are about tables and don't apply. |
| `convex/lib/christmasPayments.ts` | Whether an order is paid, from a payment the staff received and the Mercado Pago checkouts it keeps (past 20, the oldest that moved no money are dropped; it isn't a full log of attempts). |
| `convex/lib/mercadoPago.ts` | Mercado Pago's Orders API over REST: making, fetching and ending a checkout, refunding a paid one, and the webhook signature. |
| `convex/christmasOrders.ts` | `place`, the order page's `byToken` / `checkout` / `confirmReturn`, payments, and the admin's functions, `add` among them. |
| `convex/lib/orderTemplates.ts` | Text of the WhatsApp template `pedido_navidad_confirmado`, also in a `_notas` version that repeats the customer's notes, both with a "Ver pedido" button to the order's page. |
| `convex/christmasWhatsapp.ts` | Sends it (at most once per order), retries, and applies YCloud's delivery updates, which arrive through the bookings' webhook. |
| `src/routes/navidad.tsx` | The order form, a step at a time: one TanStack Form, with a form group per step. |
| `src/routes/navidad_.pedido.$token.tsx` | The order's page: its status, paying, and the WhatsApp chat. Its token (256 random bits) is the key. The page is kept out of search engines and the `Referer`; Vercel Analytics and Speed Insights record its address with the token replaced by `[token]`. |
| `src/routes/admin._authed._admin.navidad.tsx` | /admin/navidad. |
| `src/components/christmas-order-form.tsx` | The "Agregar pedido" dialog of /admin/navidad. |

Like the bookings, orders get a WhatsApp message from the restaurant's
number, one paid message per order: "Pedido confirmado" when Mercado Pago
approves the payment, sent at most once. An order paid outside Mercado Pago
gets no template: the staff are in the chat where the payment was agreed,
and "Recibí el pago" offers that chat with the confirmation typed,
which costs nothing (Meta charges every template, even inside the 24 h
window, since October 2026). An unfinished Mercado Pago checkout gets
nothing. Orders with notes get the `_notas` version of the template, which
repeats them, as bookings do; a note too long to fit WhatsApp's 1024
characters next to a big order is cut short with "…". /admin/navidad and
the order's page show how the message went; until Meta approves the
templates, it fails and the admin shows "no le llegó". Neither the message
nor the order's page show the order's number: it goes up with every order,
so it would tell customers how many orders there are. Only /admin shows it.
Abuse limits: 3 orders per phone number per 24 h (as for bookings) and 30
per hour overall. The dates live in
`convex/lib/christmasPickup.ts` (`PICKUP_DATE`, `ORDERS_LAST_DATE`), and the
form says when orders close; after that `/navidad` says orders are over.

### Setting up Mercado Pago

1. In [Mercado Pago Developers](https://www.mercadopago.com.ar/developers/panel/app),
   signed in with the restaurant's account, create an application for
   **Checkout Pro**.
2. Register the webhook URL shown in **Integraciones** for Order events.
   Save the application's access token and webhook signing secret there.
   Use the test application on a test deployment first. Test approval and
   rejection with [Mercado Pago's test cards](https://www.mercadopago.com.ar/developers/es/docs/checkout-pro-orders/integration-test/test-purchase-with-card).
3. Repeat with production credentials and the production webhook URL in
   the correct restaurant. Keep the account that took each payment available
   for refunds. Only rotate credentials within the same merchant account.

Without Mercado Pago credentials the form refuses the order ("En este
momento no podemos tomar pedidos online…") before saving anything. If
Mercado Pago itself fails after the order is saved, the order's page says so
and offers to retry, or to write on WhatsApp. The
public pages stop waiting for the backend after 15–20 s and say so, instead
of spinning: Convex holds calls while it can't connect and sends them when
it can, so an order may still be saved later, and the form then opens it.
Mercado Pago can't notify a local backend, so on a dev server a test
payment lands when the customer comes back: Mercado Pago returns them to the
order's page at `SITE_URL`, which looks the checkout up. Set `SITE_URL` to
an `https` address your browser reaches the dev server at (`tailscale
serve`, for instance). A customer who closes the tab instead sees the
payment when they press "Pagar" again, since that looks it up too; nothing
else does without the webhook.

The test credentials of a Checkout Pro application are the production
credentials of a `TestApp-…` application that Mercado Pago creates in the
test seller account. Paying as a guest with a test card needs the e-mail of
the test buyer account. With any other email, Mercado Pago rejects the
payment because only one side is a test account.

| Convex env var | Required | Default |
| --- | --- | --- |
| `SITE_URL` | no | `https://lossabios.com.ar` (where Mercado Pago sends the customer back, and the /menu a menu save has rendered again) |

## Setting up Convex and Clerk

Data lives in Convex. Staff sign in to `/admin` with Clerk. The restaurant's
Clerk organization determines which records staff can access.

1. `pnpm dev` runs `convex dev` and `vite dev` together. The first run creates
   the local Convex deployment and writes `VITE_CONVEX_URL` to `.env.local`.
2. Fill the rest of `.env.local` from `.env.example`: the Clerk keys of the
   development instance (Clerk dashboard → API keys).
3. On the Convex deployment, set:
   - `npx convex env set CLERK_FRONTEND_API_URL https://<your-app>.clerk.accounts.dev`
   - `INTEGRATIONS_MASTER_KEY` as described under *Managing multiple restaurants*.
4. In the Clerk dashboard:
   - Enable the **Convex** integration (no JWT template needed: the session
     token carries the active organization as `o.id` / `o.rol`).
   - Enable **Organizations** (membership optional: the app sends a session
     without an active organization to `/admin/business`). For self-service,
     [allow users to create organizations](https://clerk.com/docs/guides/organizations/configure)
     and set the [creator role](https://clerk.com/docs/guides/organizations/control-access/roles-and-permissions)
     to `org:admin`. Set creation limits appropriate for your deployment.
   - Sign-in is **Google** alone; Email, phone and username stay off.
   - Leave sign-up **Open**: staff create their account by signing in with
     Google (see below). Access to each existing restaurant requires membership.
   - Set the paths: sign-in `/admin/sign-in`, sign-up `/admin/sign-up`.
   - Create the "Los Sabios" organization. Once the owner has signed in with
     Google, add them to it as `admin` from the organization's **Members**
     page in the dashboard.

### Managing multiple restaurants

Every organization in the connected Clerk instance gets its own staff panel.
Keep user-created organizations disabled if only your team should be able to
open restaurants. A user can belong to multiple teams with different roles.
Select **Cambiar** beside the restaurant name in the admin header to search
and switch restaurants. Choosing another restaurant loads a fresh panel
with that team's data. On sign-in, `/admin/business` lets users pick a team
or automatically enters their only restaurant.

#### One-time platform setup and Los Sabios migration

1. Generate a separate 32-byte random key for each deployment, for example
   with `openssl rand -hex 32`. Save its 64 hexadecimal characters as
   `INTEGRATIONS_MASTER_KEY` in the **Convex deployment** and store a
   backup in a password manager. Keep the key off the client. Replacing or
   losing it makes existing credentials unreadable without re-encryption.
   Use a different key for test data. Do not copy production secrets into
   previews.
2. Deploy the schema and functions before the frontend. On the existing
   deployment keep the original `RESTAURANT_ORG_ID` and unsuffixed provider
   variables in place initially. After the production deployment succeeds,
   run the internal action `integrations:initialize` with `{}` once in the
   Convex production dashboard or from this project's directory.

   ```sh
   pnpm exec convex run integrations:initialize '{}' --prod
   ```

   It binds the original organization and imports its Mercado Pago and YCloud
   settings with encrypted keys and signing secrets. Running it again
   cannot overwrite saved credentials. On a fresh deployment with no legacy
   settings, run it with `{"primaryOrgId":"org_ABC"}` using the original
   Los Sabios organization ID. This step is only for the shared root site.
3. Check the original menu, a booking, existing payment links, webhook
   delivery and **Integraciones** before removing the old restaurant
   variables. Before import the original site continues reading legacy
   settings. After import its database row is authoritative. Remove the old
   variables below from that Convex deployment after verifying migration.

   ```text
   RESTAURANT_ORG_ID
   MERCADOPAGO_ACCESS_TOKEN
   MERCADOPAGO_WEBHOOK_SECRET
   WHATSAPP_FROM
   YCLOUD_API_KEY
   YCLOUD_WEBHOOK_SECRET
   YCLOUD_TEMPLATE_NAME
   YCLOUD_NOTES_TEMPLATE_NAME
   YCLOUD_TEMPLATE_LANGUAGE
   ```

   Keep `INTEGRATIONS_MASTER_KEY`, the shared `SITE_URL`, Clerk settings,
   the deployment-wide `WHATSAPP_SEND` switch, any `YCLOUD_API_BASE_URL`
   override and original webhook URLs.
   Existing bookings, menus and orders require no rewrite.

Every new restaurant stores its own credentials through the app. Additional
organization IDs and provider credentials never need deployment variables.
The integration page requires an organization admin. It returns saved-field
indicators and nonsecret settings. Blank credential inputs preserve the
previous encrypted values. A configured status means settings are present.
Verify payments and delivery separately with the providers.

**Opening a restaurant**

1. Sign in with Google and select **Crear organización** from **Cambiar**
   or the sign-in picker at `/admin/business`. Enter the organization name
   and confirm. Clerk creates a separate organization for the restaurant
   with its own team, menu and reservations. The app opens the site setup.
   If Clerk disables creation, an operator can create the organization
   in Clerk and assign the first administrator.
2. In that restaurant's **Sitio** (`/admin/restaurant`), choose its permanent
   URL, name, logo, brand color, address, WhatsApp number and weekly hours.
   The first save reserves the URL even if the site stays unpublished.
   Leave both times blank to close a service. Public bookings start at
   opening and repeat every 30 minutes before closing. **Cierres** can block
   individual services on specific dates.
3. Fill in **Menú** and **Avisos**. New menus start empty. Check **Publicar
   sitio y recibir reservas** and save. Visitors use `/r/<slug>` for the menu
   and `/r/<slug>?vista=reserva` to book. Unpublishing blocks new public
   bookings and orders. Existing cancellation and order links and payment
   updates keep working. Unpublish before deleting an organization in Clerk,
   since deleting it does not remove its Convex data.

#### Connecting a custom domain

Each additional restaurant can have one exact public hostname, such as
`norte.example` or `menu.norte.example`. The alternate `/r/<slug>` address
continues working. A platform operator controls the hostname independently of
the editable profile because it receives customer links and payment returns.

1. Save the restaurant in **Sitio** and confirm its permanent slug. It can
   stay unpublished while you configure the domain.
2. [Add the hostname to the same Vercel project](https://vercel.com/docs/domains/working-with-domains/add-a-domain).
   Follow the DNS instructions shown for that hostname, verify ownership and
   confirm HTTPS works. Assign the domain to the production deployment.
   For a second spelling such as `www`, configure a redirect to the chosen
   hostname in Vercel. Each DNS name needs its own setup.
3. In the matching Convex deployment, run the internal function
   `restaurants:setDomain` with the saved slug and the verified hostname.
   For example, use the following arguments in the dashboard.

   ```json
   { "slug": "norte", "domain": "norte.example" }
   ```

   Enter only the hostname. The function rejects reserved names and domains
   already assigned to another restaurant. It records the mapping after
   verification. It does not change DNS or check ownership itself.
4. Confirm **Dominio propio** in **Sitio**, publish and check the domain's
   homepage and `/?vista=reserva`. The order view is `/?vista=navidad` during
   the ordering window. Update the restaurant's approved WhatsApp URL buttons
   if customers should receive the new hostname. New Mercado Pago checkouts
   and staff payment links automatically use it. Keep the original webhook
   endpoints, `SITE_URL` and shared staff login at
   `https://lossabios.com.ar/admin`.

The homepage is rendered per request. Vercel redirects the exact shared page
paths `/menu`, `/reserva` and `/navidad` on custom hosts before they reach the
cached Los Sabios pages. Unknown or unpublished domains return a 404 at the
root. Existing order and cancellation links remain usable while unpublished.

To disconnect, run the same function with `"domain": null`. Before removing
a domain, account for links already sent, open checkouts and approved WhatsApp
templates. Keep control of the old hostname while those links are in use.
Disconnecting restores the shared URLs for new links and cannot rewrite old
links.

#### Optional integrations

Open **Integraciones** (`/admin/integrations`) after saving the site, even
before publishing. Use the webhook and button URLs shown for that restaurant.
Webhook URLs use the permanent site slug. Los Sabios retains its original
URLs. Staff can accept bookings and share their WhatsApp contact link
without either integration.

- For WhatsApp follow *Going live* above. The automatic confirmations
  checkbox pauses sending without deleting the settings.
- For payments follow *Setting up Mercado Pago*. Enable Christmas ordering
  separately in **Sitio**. Keep payment credentials available for outstanding
  orders, webhooks and refunds even after closing orders.

Restaurants share Buenos Aires time, Argentine pesos, menu categories and
the optional 2026 Christmas catalog, prices, pickup slots and deadline.
Online checkout covers Christmas orders only. The original Los Sabios
pages, branding and schedule continue to use their existing settings.

### Who can do what

- The organization's `admin` (owner) adds and removes staff in **Equipo**
  (`/admin/members`); they join as `member`. The owner types the email of the
  person's Google account in **Agregar al equipo**, before or after they first
  sign in (`src/server/members.ts`, called from `src/server/functions.ts`):
  - If they already signed in, they are in at once. Clerk keeps the Google
    address on the account even with Email off, which is what the lookup
    uses. If they are waiting on "Todavía no estás en el equipo", **Ya me
    agregaron** takes them in.
  - If not, the address is listed under **Pendientes**, stored in the
    organization's private metadata (`pendingMembers`, only readable with
    the secret key). At `/admin/business` the app server checks their verified
    Google addresses against an index of pending invitations. Each server
    worker caches candidate organization IDs for up to 30 seconds, so a new
    invitation from another worker can take that long to appear. The server
    rechecks the invitation in Clerk before adding anyone to a team.

  Clerk's own **Invite** button is hidden: its invitations are emailed, and
  Clerk refuses them while Email is off ("This organization doesn't support
  email invitations"). Removing people and making someone an `admin` is
  Clerk's member list below the form.
- Every member sees, adds, cancels and deletes bookings in **Reservas**
  (`/admin`, the page the admin opens on).
- Customers, without signing in, can only cancel their own booking, with the
  link in its WhatsApp confirmation (`reservations.cancelWithLink`).
- Every member manages **Cierres** (`/admin/cierres`): closing online booking
  for a lunch, a dinner or a whole day. The booking page derives the
  customer-facing text from the date, service and reason
  (`src/lib/booking-closures.ts`), and `reservations.create` refuses closed
  slots.
- Every member edits the **Menú** (`/admin/menu`) and the **Avisos**
  (`/admin/avisos`); see *The menu and the notices*.
- Permissions are enforced in the Convex functions (`requireOrgId` /
  `requireAdminOrgId` in `convex/auth.ts`); what the UI hides is only UX.
  They scope staff data to the active organization in the verified session token.
  The admin route guard asks Convex for the same decision (`convex/access.ts`)
  before rendering.

## Worktrees

Use this setup only for trusted branches. When reviewing an external
contribution, use a separate checkout with synthetic data and no access to
your regular development credentials.

`pnpm worktree:setup` (run inside a git worktree) copies `.env.local` and the
local Convex deployment from the main checkout, and gives the worktree its own
Vite `PORT` and Convex ports, so several worktrees can run `pnpm dev` at once.
Clerk only trusts the exact localhost origin, which is why the port is fixed
per worktree (`strictPort`) instead of drifting to a free one.

T3 Code runs it by itself for every worktree it creates: `t3.json` declares
it as the project's setup script (import it once from the scripts menu, under
"From t3.json"). The thread's agent waits for it to finish, so it never starts
in a worktree that has no `node_modules` or `.env.local` yet.

## Branches

- `dev` is the default branch and holds the nightly builds. Every pull
  request targets `dev`.
- `main` is production. The **Release to production** workflow fast-forwards
  it to the selected `dev` commit. The `production-source` check fails any PR
  targeting `main` unless it comes from this repository's `dev` branch.
  A passing check verifies the source only. Use the workflow to release.

## Release to production

1. Check the latest commit on `dev` and wait for its push CI run to pass.
2. Open **Actions → Release to production → Run workflow**, select `dev`,
   and run it. Other branches are skipped.
3. Check the production deployment in Vercel. The workflow moves the Git
   branch only. The release app pushes the commit to trigger deployment.

The workflow pins the commit at dispatch. If `dev` moves before the final
check, review the new tip and start a fresh run. If `main` already points to
the selected commit, nothing changes. If the branches diverge, GitHub rejects
the update. Reconcile the production changes through a PR to `dev` before
retrying. Never force-push a release.

### Protecting main

Without enforced branch rules, a writer can still push or merge directly
despite a failed check. To enforce the release process on GitHub, configure
branch rules and a dedicated release app.

1. Create a dedicated GitHub App with repository **Contents → Read and write**
   and install it only on this repository.
2. Restrict the `release-main` Actions environment to the `dev` branch.
   Set its variable `RELEASE_APP_CLIENT_ID` and secret
   `RELEASE_APP_PRIVATE_KEY` from the app. The workflow requires both credentials.
3. In an active ruleset targeting only `main`, enable **Restrict updates**.
   Grant **Always allow** bypass only to the release app so it can update
   the branch without a PR. In a separate ruleset, block force pushes and
   deletions on `main` with no bypass, including for the app.
4. If using **Require a pull request before merging** on `main`, require
   `production-source` from GitHub Actions in the ruleset with the release
   app bypass. Without that bypass the PR rule blocks the fast-forward.
5. Protect `dev` with required PRs and the `check` status check. Review
   changes to release automation before merging them.

## Deploy (Vercel)

- Build command:
  `npx convex deploy --cmd 'pnpm build' --cmd-url-env-var-name VITE_CONVEX_URL`,
  with the production `CONVEX_DEPLOY_KEY` in the Vercel project. It deploys
  the Convex functions and hands the deployment's URL to the build.
- Vercel env vars: `VITE_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` of the
  Clerk production instance. `vite build` refuses to run without them.
- On the production Convex deployment: `CLERK_FRONTEND_API_URL` and
  `INTEGRATIONS_MASTER_KEY`. Initialize the original site once as described
  in *Managing multiple restaurants*.
- `ISR_BYPASS_TOKEN`, the same value in the Vercel project (Production) and
  on the production Convex deployment, so a menu save has Vercel render
  `/menu` again (see *The menu*). Make one with `openssl rand -hex 32`. A
  production build refuses to run without it; previews may go without.
- `BLOB_READ_WRITE_TOKEN`, for the flavor photos the staff upload in
  `/admin/menu` (see *The menu*): in the Vercel project, Storage → create a
  Blob store with **public** access and connect it to the project, which
  sets the variable for every environment. To upload from a local dev
  server, copy it into `.env.local`. Without it the site works, but
  uploading a photo doesn't.
- `/reserva` and `/navidad` are prerendered to static HTML; `/menu` is an
  ISR page, rendered when asked for and kept by Vercel until the menu
  changes; `/admin` and the order and cancel pages are rendered per
  request. A preview reads its own Convex deployment's menu:
  `DEFAULT_MENU`, unless someone saved one there.

## Monitoring

Errors go to Sentry, visits to PostHog, page load speed to Vercel Speed
Insights. Sentry and PostHog stay off until their keys are set, so a local dev
server and the tests send nothing.

**Sentry** (one project, platform TanStack Start):

- Vercel env vars: `SENTRY_DSN`, the project's DSN (the build hands it to the
  browser too). For readable stack traces also `SENTRY_AUTH_TOKEN`,
  `SENTRY_ORG` and `SENTRY_PROJECT`: the build then uploads the source maps to
  Sentry and leaves them out of the site. Without them errors still arrive,
  minified. Each event carries Vercel's environment (`production`,
  `preview`); set the variables for Production only to keep previews out.
- On the production Convex deployment:
  `npx convex env set --prod SENTRY_DSN <same DSN>`. Convex's own Sentry
  integration needs the Pro plan, so `convex/monitoring.ts` reports directly:
  crashed actions and webhooks, WhatsApp messages that failed, Mercado Pago
  calls that failed, webhooks with a bad signature or no secret, and, every
  15 minutes (`convex/crons.ts`), messages stuck without a delivery status or
  refunds stuck as requested. Optional `SENTRY_ENVIRONMENT` (default
  `production`) labels them. Without `SENTRY_DSN` this only logs.
- In Sentry:
  - **Crons**: the health check creates the monitor `convex-health-check` on
    its first run, and Sentry alerts when a run goes missing (Convex down, or
    the cron broken).
  - **Uptime**: add an uptime monitor for `https://lossabios.com.ar/menu`.
  - **Alerts**: the project's default alert emails each new issue; choose who
    gets it in its alert rule. A failed WhatsApp message is grouped by its
    reason, so a reason only alerts once. Those caused by the customer's
    number (not on WhatsApp, for instance) can be ignored for good.

**PostHog**:

- Vercel env vars: `VITE_POSTHOG_KEY`, the project's API key, and
  `VITE_POSTHOG_HOST` for a region other than US (`https://eu.i.posthog.com`).
  Production only, as above.
- It records page views, clicks, and the steps the funnels are made of
  (`AnalyticsEvent` in `src/lib/posthog.ts`). Session replay is turned on in
  the project's settings.
- The site loads PostHog's slim build with only those parts, about half the
  size. Feature flags, surveys and experiments won't work until their
  extension is added in `src/lib/posthog-client.ts`.
- Privacy: PostHog never runs on `/admin`. Booking and order tokens in
  addresses become `[token]`, and the message in a WhatsApp link `[message]`,
  in events, replays (the page's address and each request's included) and
  Sentry reports. Replays hide what's typed, and the text of any element with
  class `ph-mask`: add it to anything new that shows a customer's details.
  They never keep request headers or bodies, whatever the project's settings
  say.

## CI

`.github/workflows/ci.yml` runs on pull requests and pushes to `dev` and
`main`. It runs the [getting started checks](#getting-started) without
secrets. Vercel handles preview builds for trusted branches.

Those preview builds run `convex deploy` with a preview deploy key, which
claims a Convex preview deployment named after the branch.
`.github/workflows/convex-preview-cleanup.yml` deletes it as soon as the pull
request closes, so merged branches do not sit on the team's deployment quota
until Convex expires them. It needs the `CONVEX_TEAM_ACCESS_TOKEN` repository
secret, a team access token (Convex dashboard → Team Settings → Access Tokens)
of the team that owns the `lossabios` project. The same script runs by hand
with `pnpm convex:delete-previews <branch ...> [--dry-run]`; it only ever
deletes this project's previews.

## Where we use Effect

Effect 4 coordinates work that can fail or needs cleanup. Import the modules
you use directly, for example `import * as Effect from "effect/Effect"`.
Compose operations with `Effect.fn` or `Effect.gen` and run them where a
Convex action, server function or browser callback needs a Promise.

- `convex/lib/httpClient.ts` gives each request one deadline, including the
  response body. YCloud and Mercado Pago decode replies with Effect Schema.
  A lost body after a successful WhatsApp send still counts as acceptance.
- Convex schedules retries for messages and payments. Each WhatsApp attempt
  checks the booking or payment again before sending. The browser uses an
  Effect schedule for Clerk token retries and wakes up on reconnect.
- `src/server/members.ts` supplies the Clerk client per request. Tests supply
  a fake client to the same membership operations.
- `src/lib/image.ts` releases the original bitmap as soon as drawing finishes.
- `src/lib/with-timeout.ts` lets the order form stop waiting while Convex
  can still return a saved order later.

Keep pure booking and pricing rules as ordinary functions. Convex owns
transactional reads and writes, and TanStack Query owns the UI query cache.

## License and credits

The source code and documentation are available under the [MIT License](LICENSE).
The same license covers the following upstream work included here.

- [TanStack starter](https://github.com/TanStack/cli) — Copyright (c) 2021-present Tanner Linsley
- [shadcn/ui](https://github.com/shadcn-ui/ui) components in `src/components/ui` — Copyright (c) 2023 shadcn

The [Convex editor rules](.cursorrules) come from
[awesome-cursorrules](https://github.com/PatrickJS/awesome-cursorrules/blob/main/LICENSE)
under CC0 1.0. Dependencies retain their own licenses.

The MIT license for the code does not grant rights to the restaurant's
branding, logos, artwork or product photos. Use your own assets or obtain
permission from the rights holders.

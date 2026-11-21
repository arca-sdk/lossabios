Welcome to your new TanStack Start app! 

# Reservations with WhatsApp confirmation

`/reserva` books the table directly. The booking is stored in Convex
(`reservations` table), the customer sees a confirmation right away, and a
WhatsApp confirmation is sent from the restaurant's own number
through [YCloud](https://www.ycloud.com) (WhatsApp Business App Coexistence,
so the number keeps working in the WhatsApp Business app on the phone).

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
| `convex/reservations.ts` | `create` mutation, live `confirmation` query, the cancel page's `cancelLink` / `cancelWithLink`, and the admin's `listUpcoming` / `listForDay` / `add` / `setStatus` / `remove`. |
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
4 people (up to 100) and up to a year ahead. Past slots and Tuesdays are still
refused, and so is a second booking for the same number, day and time. The
WhatsApp confirmation is optional (ticked by default). It never repeats the
notes, which are for the staff. The admin marks these bookings as added by
the staff.

## Local development

`pnpm dev` (see *Setting up Convex and Clerk* below; the Convex deployment
needs `CLERK_FRONTEND_API_URL` and `RESTAURANT_ORG_ID` even for the public
page). Without `YCLOUD_API_KEY` nothing is sent: the booking is saved and the
confirmation screen says the WhatsApp could not be delivered. `pnpm test` runs
the unit tests in `src/` and `tests/`, and `pnpm typecheck` type-checks the app
and the Convex functions.

## Going live

1. **Deploy** as described in *Deploy (Vercel)* below, so production has its
   own Convex deployment.
2. **YCloud API key** → Convex dashboard, Production → Settings → Environment
   variables: `YCLOUD_API_KEY` = key from YCloud → Developers → API Keys.
3. **Run the setup** (dashboard → Functions → `ycloudSetup:run` → Run, with `{}`).
   It confirms `+5491128845383` is connected, submits both templates to Meta
   (or resubmits one if Meta rejected an older text) and registers
   `https://<deployment>.convex.site/webhooks/ycloud`. Its `nextSteps` output
   tells you what is left. Locally, run `npx convex run ycloudSetup:run`; it
   skips the webhook because YCloud can't reach your computer.
4. **Webhook secret**: add `YCLOUD_WEBHOOK_SECRET` with the signing secret
   from YCloud → Developers → Webhooks (the setup never prints it).
5. **Wait for Meta** to approve the templates (minutes to a day). Re-run
   `ycloudSetup:run` until every entry in `templates` is `APPROVED`, then make
   a test booking with your own number, once without notes and once with
   notes, and try the **Cancelar reserva** button. Until a template is
   approved, the bookings that use it get no WhatsApp confirmation (the admin
   lists them as not delivered). The button's link is fixed in the templates
   (`https://lossabios.com.ar/reserva/cancelar/…`); moving the site to another
   domain means submitting new ones.
6. Keep the YCloud wallet topped up: each confirmation is a Meta utility
   message (about US$0.026 in Argentina).

| Convex env var | Required | Default |
| --- | --- | --- |
| `YCLOUD_API_KEY` | yes | none (sending disabled) |
| `YCLOUD_WEBHOOK_SECRET` | yes, for delivery status | none (webhooks answer 503) |
| `WHATSAPP_FROM` | no | `+5491128845383` |
| `YCLOUD_TEMPLATE_NAME` | no | `confirmacion_reserva_v2` |
| `YCLOUD_NOTES_TEMPLATE_NAME` | no | `confirmacion_reserva_notas_v2` |
| `YCLOUD_TEMPLATE_LANGUAGE` | no | `es_AR` |

The two template overrides must point at templates with the same variables
and the same "Cancelar reserva" link button.

Abuse limits (in `convex/reservations.ts`): 3 bookings per phone number per
24 h and 40 bookings per hour overall; above that the form asks the customer
to write on WhatsApp.


# Getting Started

To run this application:

```bash
pnpm install
pnpm dev
```

# Building For Production

To build this application for production:

```bash
pnpm build
```

## Testing

This project uses [Vitest](https://vitest.dev/) for testing. You can run the tests with:

```bash
pnpm test
```

## Styling

This project uses [Tailwind CSS](https://tailwindcss.com/) for styling.

### Removing Tailwind CSS

If you prefer not to use Tailwind CSS:

1. Remove the demo pages in `src/routes/demo/`
2. Replace the Tailwind import in `src/styles.css` with your own styles
3. Remove `tailwindcss()` from the plugins array in `vite.config.ts`
4. Uninstall the packages: `pnpm add @tailwindcss/vite tailwindcss --dev`


## Setting up Convex and Clerk

Data lives in Convex; the staff sign in to `/admin` with Clerk. The pattern
(organization = owner of every row, roles, route guards) follows
new-arca-sdk's `apps/pos`.

1. `pnpm dev` runs `convex dev` and `vite dev` together. The first run creates
   the local Convex deployment and writes `VITE_CONVEX_URL` to `.env.local`.
2. Fill the rest of `.env.local` from `.env.example`: the Clerk keys of the
   development instance (Clerk dashboard → API keys).
3. On the Convex deployment, set:
   - `npx convex env set CLERK_FRONTEND_API_URL https://<your-app>.clerk.accounts.dev`
   - `npx convex env set RESTAURANT_ORG_ID org_...` — the Los Sabios
     organization, whose closures the public booking page shows. Visitors
     aren't signed in, so it can't come from a token. It is also the only
     organization the Convex functions accept from staff.
4. In the Clerk dashboard:
   - Enable the **Convex** integration (no JWT template needed: the session
     token carries the active organization as `o.id` / `o.rol`).
   - Enable **Organizations** (membership optional: the app sends a session
     without an active organization to `/admin/business`) and turn off
     organization creation by users.
   - Sign-in is **Google** alone; Email, phone and username stay off.
   - Leave sign-up **Open**: staff create their account by signing in with
     Google (see below). Anyone the owner didn't add only gets "Todavía no
     estás en el equipo", and Convex refuses them anyway.
   - Set the paths: sign-in `/admin/sign-in`, sign-up `/admin/sign-up`.
   - Create the "Los Sabios" organization. Once the owner has signed in with
     Google, add them to it as `admin` from the organization's **Members**
     page in the dashboard.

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
    the secret key). The first time they sign in with Google, `/admin/business`
    finds their verified address there, adds them and takes them in. The app
    server learns the restaurant's organization from Convex
    (`access.restaurantOrganization`), since they have none yet.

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
- Permissions are enforced in the Convex functions (`requireOrgId` /
  `requireAdminOrgId` in `convex/auth.ts`); what the UI hides is only UX.
  They refuse any organization other than `RESTAURANT_ORG_ID`, so an
  account outside Los Sabios gets no data even if Clerk lets it sign in. The
  admin's route guard asks Convex the same (`convex/access.ts`) before
  rendering, so that account only ever sees a "Sin acceso" page.

### Worktrees

`pnpm worktree:setup` (run inside a git worktree) copies `.env.local` and the
local Convex deployment from the main checkout, and gives the worktree its own
Vite `PORT` and Convex ports, so several worktrees can run `pnpm dev` at once.
Clerk only trusts the exact localhost origin, which is why the port is fixed
per worktree (`strictPort`) instead of drifting to a free one.

T3 Code runs it by itself for every worktree it creates: `t3.json` declares
it as the project's setup script (import it once from the scripts menu, under
"From t3.json"). The thread's agent waits for it to finish, so it never starts
in a worktree that has no `node_modules` or `.env.local` yet.

### Branches

- `dev` is the default branch and holds the nightly builds. Every pull
  request targets `dev`.
- `main` is production: it only moves when `dev` is merged into it.

### Deploy (Vercel)

- Build command:
  `npx convex deploy --cmd 'pnpm build' --cmd-url-env-var-name VITE_CONVEX_URL`,
  with the production `CONVEX_DEPLOY_KEY` in the Vercel project. It deploys
  the Convex functions and hands the deployment's URL to the build.
- Vercel env vars: `VITE_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` of the
  Clerk production instance. `vite build` refuses to run without them.
- On the production Convex deployment: `CLERK_FRONTEND_API_URL` and
  `RESTAURANT_ORG_ID` (the production instance's organization id).
- `/menu` and `/reserva` are prerendered to static HTML; `/admin` is rendered
  per request.

### CI

`.github/workflows/ci.yml` runs on every pull request and on pushes to `dev`
and `main`: `pnpm install --frozen-lockfile` with pnpm 10 (the one Vercel
installs with), then `pnpm typecheck` once package.json has that script, and
`pnpm test`. It needs no secrets or env vars because `vite build` is left to
Vercel, which builds every pull request.

Those preview builds run `convex deploy` with a preview deploy key, which
claims a Convex preview deployment named after the branch.
`.github/workflows/convex-preview-cleanup.yml` deletes it as soon as the pull
request closes, so merged branches do not sit on the team's deployment quota
until Convex expires them. It needs the `CONVEX_TEAM_ACCESS_TOKEN` repository
secret, a team access token (Convex dashboard → Team Settings → Access Tokens)
of the team that owns the `lossabios` project. The same script runs by hand
with `pnpm convex:delete-previews <branch ...> [--dry-run]`; it only ever
deletes this project's previews.


## T3Env

- You can use T3Env to add type safety to your environment variables.
- Add Environment variables to the `src/env.mjs` file.
- Use the environment variables in your code.

### Usage

```ts
import { env } from "#/env";

console.log(env.VITE_APP_TITLE);
```






## Routing

This project uses [TanStack Router](https://tanstack.com/router) with file-based routing. Routes are managed as files in `src/routes`.

### Adding A Route

To add a new route to your application just add a new file in the `./src/routes` directory.

TanStack will automatically generate the content of the route file for you.

Now that you have two routes you can use a `Link` component to navigate between them.

### Adding Links

To use SPA (Single Page Application) navigation you will need to import the `Link` component from `@tanstack/react-router`.

```tsx
import { Link } from "@tanstack/react-router";
```

Then anywhere in your JSX you can use it like so:

```tsx
<Link to="/about">About</Link>
```

This will create a link that will navigate to the `/about` route.

More information on the `Link` component can be found in the [Link documentation](https://tanstack.com/router/v1/docs/framework/react/api/router/linkComponent).

### Using A Layout

In the File Based Routing setup the layout is located in `src/routes/__root.tsx`. Anything you add to the root route will appear in all the routes. The route content will appear in the JSX where you render `{children}` in the `shellComponent`.

Here is an example layout that includes a header:

```tsx
import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'My App' },
    ],
  }),
  shellComponent: ({ children }) => (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <header>
          <nav>
            <Link to="/">Home</Link>
            <Link to="/about">About</Link>
          </nav>
        </header>
        {children}
        <Scripts />
      </body>
    </html>
  ),
})
```

More information on layouts can be found in the [Layouts documentation](https://tanstack.com/router/latest/docs/framework/react/guide/routing-concepts#layouts).

## Server Functions

TanStack Start provides server functions that allow you to write server-side code that seamlessly integrates with your client components.

```tsx
import { createServerFn } from '@tanstack/react-start'

const getServerTime = createServerFn({
  method: 'GET',
}).handler(async () => {
  return new Date().toISOString()
})

// Use in a component
function MyComponent() {
  const [time, setTime] = useState('')
  
  useEffect(() => {
    getServerTime().then(setTime)
  }, [])
  
  return <div>Server time: {time}</div>
}
```

## API Routes

You can create API routes by using the `server` property in your route definitions:

```tsx
import { createFileRoute } from '@tanstack/react-router'
import { json } from '@tanstack/react-start'

export const Route = createFileRoute('/api/hello')({
  server: {
    handlers: {
      GET: () => json({ message: 'Hello, World!' }),
    },
  },
})
```

## Data Fetching

There are multiple ways to fetch data in your application. You can use TanStack Query to fetch data from a server. But you can also use the `loader` functionality built into TanStack Router to load the data for a route before it's rendered.

For example:

```tsx
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/people')({
  loader: async () => {
    const response = await fetch('https://swapi.dev/api/people')
    return response.json()
  },
  component: PeopleComponent,
})

function PeopleComponent() {
  const data = Route.useLoaderData()
  return (
    <ul>
      {data.results.map((person) => (
        <li key={person.name}>{person.name}</li>
      ))}
    </ul>
  )
}
```

Loaders simplify your data fetching logic dramatically. Check out more information in the [Loader documentation](https://tanstack.com/router/latest/docs/framework/react/guide/data-loading#loader-parameters).

# Demo files

Files prefixed with `demo` can be safely deleted. They are there to provide a starting point for you to play around with the features you've installed.

# Learn More

You can learn more about all of the offerings from TanStack in the [TanStack documentation](https://tanstack.com).

For TanStack Start specific documentation, visit [TanStack Start](https://tanstack.com/start).

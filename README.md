Welcome to your new TanStack Start app! 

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
   - Set sign-up to **Restricted** (invite-only).
   - Set the paths: sign-in `/admin/sign-in`, sign-up `/admin/sign-up`.
   - Create the "Los Sabios" organization and invite the owner as `admin`.

### Who can do what

- The organization's `admin` (owner) invites and removes staff in **Equipo**
  (`/admin/members`, Clerk's `<OrganizationProfile>`); they join as `member`.
- Every member manages **Cierres** (`/admin`): closing online booking for a
  lunch, a dinner or a whole day. The booking page derives the customer-facing
  text from the date, service and reason (`src/lib/booking-closures.ts`).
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

`.github/workflows/ci.yml` runs on every pull request and on pushes to `main`:
`pnpm install --frozen-lockfile` with pnpm 10 (the one Vercel installs with),
then `pnpm typecheck` once package.json has that script, and `pnpm test`. It
needs no secrets or env vars because `vite build` is left to Vercel, which
builds every pull request.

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

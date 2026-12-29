import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useLocation,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { SpeedInsights } from '@vercel/speed-insights/react'
import type { ConvexReactClient } from 'convex/react'

import TanStackQueryDevtools from '../integrations/tanstack-query/devtools'

import { PromoBanner } from '../components/promo-banner'

import appCss from '../styles.css?url'

import type { QueryClient } from '@tanstack/react-query'

import { redactEventUrl } from '../lib/analytics'
import { LANG_INIT_SCRIPT } from '../lib/lang'
import { NAVIDAD_INIT_SCRIPT } from '../lib/christmas-season'

interface MyRouterContext {
  queryClient: QueryClient
  convexClient: ConvexReactClient
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'Los Sabios'
      },
    ],
    links: [
      {
        rel: 'stylesheet',
        href: appCss,
      },
    ],
  }),
  shellComponent: RootDocument,
  component: RootLayout,
})

/**
 * The public pages read Convex through React Query (`convexQuery`), which
 * needs no provider; the admin (`admin.tsx`) adds Clerk and an authenticated
 * Convex provider for its own pages only, so visitors never load Clerk.
 */
function RootLayout() {
  const showPromos = useLocation({
    select: (location) => ['/menu', '/reserva', '/navidad'].includes(location.pathname),
  })

  if (!showPromos) return <Outlet />
  return (
    <PromoBanner>
      <Outlet />
    </PromoBanner>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    // The scripts below set the language and seasonal attributes before React takes
    // the page over.
    <html lang="es" suppressHydrationWarning>
      <head>
        {/* Picks the visitor's language before anything is painted. */}
        <script dangerouslySetInnerHTML={{ __html: LANG_INIT_SCRIPT }} />
        {/* Whether Christmas orders are still taken, the same way. */}
        <script dangerouslySetInnerHTML={{ __html: NAVIDAD_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        {/* Page analytics are PostHog's (src/client.tsx); this is load speed. */}
        <SpeedInsights beforeSend={redactEventUrl} />
        {children}
        <TanStackDevtools
          config={{
            position: 'bottom-right',
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
            TanStackQueryDevtools,
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}

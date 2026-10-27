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
import { Analytics } from '@vercel/analytics/react'

import { redactCancelToken } from '../lib/analytics'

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
  const isAdmin = useLocation({
    select: (location) => location.pathname.startsWith('/admin'),
  })

  return (
    <>
      {!isAdmin && <PromoBanner />}
      <Outlet />
    </>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <head>
        <HeadContent />
      </head>
      <body>
        <Analytics beforeSend={redactCancelToken} />
        <SpeedInsights beforeSend={redactCancelToken} />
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

import { Link, createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Bienvenido a TanStack Start</h1>
      <p className="mt-4 text-lg">
        Edita <code>src/routes/index.tsx</code> para empezar.
      </p>
      <p className="mt-4">
        <Link to="/pricing" className="text-primary underline">
          Ver precios →
        </Link>
      </p>
    </div>
  )
}

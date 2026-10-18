import { SignIn } from "@clerk/tanstack-react-start";
import { createFileRoute } from "@tanstack/react-router";

/**
 * Catch-all so Clerk can own its sub-paths (`/admin/sign-in/factor-one`,
 * `/admin/sign-in/sso-callback`, …) with path-based routing.
 */
export const Route = createFileRoute("/admin/sign-in/$")({
  component: SignInPage,
});

function SignInPage() {
  return (
    <div className="flex justify-center px-4 py-8">
      <SignIn path="/admin/sign-in" signUpUrl="/admin/sign-up" />
    </div>
  );
}

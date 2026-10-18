import { SignUp } from "@clerk/tanstack-react-start";
import { createFileRoute } from "@tanstack/react-router";

/**
 * Where an invited staff member creates their account. Sign-up is
 * invite-only in the Clerk dashboard, so nobody else gets past it.
 */
export const Route = createFileRoute("/admin/sign-up/$")({
  component: SignUpPage,
});

function SignUpPage() {
  return (
    <div className="flex justify-center px-4 py-8">
      <SignUp path="/admin/sign-up" signInUrl="/admin/sign-in" />
    </div>
  );
}

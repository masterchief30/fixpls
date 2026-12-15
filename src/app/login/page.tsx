import { AuthForm } from "@/components/auth-form";
import { AuthBackground } from "@/components/auth-background";

const LINK_ERRORS: Record<string, string> = {
  link_expired:
    "That sign-in link has expired or was already used. Use “Forgot password?” to get a new one, or ask for a new invite.",
  link_failed:
    "That sign-in link didn't work. Use “Forgot password?” to get a new one, or ask for a new invite.",
  auth_callback_failed:
    "That sign-in link didn't work. Use “Forgot password?” to get a new one, or ask for a new invite.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { error } = await searchParams;
  const linkError = typeof error === "string" ? LINK_ERRORS[error] ?? null : null;

  return (
    <AuthBackground>
      <AuthForm mode="login" variant="compact" initialError={linkError} />
    </AuthBackground>
  );
}

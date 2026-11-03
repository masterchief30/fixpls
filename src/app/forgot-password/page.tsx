import { AuthBackground } from "@/components/auth-background";
import { PasswordResetForm } from "@/components/password-reset-form";

export default function ForgotPasswordPage() {
  return (
    <AuthBackground>
      <PasswordResetForm mode="request" />
    </AuthBackground>
  );
}

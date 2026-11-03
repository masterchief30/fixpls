import { AuthBackground } from "@/components/auth-background";
import { PasswordResetForm } from "@/components/password-reset-form";

export default function ResetPasswordPage() {
  return (
    <AuthBackground>
      <PasswordResetForm mode="update" />
    </AuthBackground>
  );
}

import { AuthForm } from "@/components/auth-form";
import { AuthBackground } from "@/components/auth-background";

export default function LoginPage() {
  return (
    <AuthBackground>
      <AuthForm mode="login" variant="compact" />
    </AuthBackground>
  );
}

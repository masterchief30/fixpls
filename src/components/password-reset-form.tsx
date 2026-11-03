"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getAuthCallbackUrl } from "@/lib/auth-redirect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

interface PasswordResetFormProps {
  mode: "request" | "update";
}

const MIN_PASSWORD_LENGTH = 6;

const inputClassName =
  "h-10 border-white/15 bg-white/5 px-3 text-zinc-100 placeholder:text-zinc-400 focus-visible:border-white/35 focus-visible:ring-white/20";

export function PasswordResetForm({ mode }: PasswordResetFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === "update") {
      if (password.length < MIN_PASSWORD_LENGTH) {
        setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
    }

    setLoading(true);
    const supabase = createClient();

    try {
      if (mode === "request") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: getAuthCallbackUrl("/reset-password"),
        });
        if (error) throw error;
        setNotice(
          "If an account exists for that email, a password reset link is on its way."
        );
      } else {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        router.push("/workspaces");
        router.refresh();
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "An error occurred";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="w-full max-w-sm border-white/15 bg-slate-900/55 text-zinc-100 shadow-[0_20px_60px_-24px_rgba(8,15,40,0.9)] backdrop-blur-md">
      <CardHeader className="pb-3">
        <CardTitle className="text-2xl font-semibold tracking-tight text-white">
          {mode === "request" ? "Forgot password" : "Set new password"}
        </CardTitle>
        <CardDescription className="text-sm text-zinc-300">
          {mode === "request"
            ? "Enter your email and we'll send you a link to reset your password."
            : "Choose a new password for your account."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "request" ? (
            <div className="space-y-2">
              <Label htmlFor="email" className="text-zinc-200">
                Email
              </Label>
              <Input
                id="email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClassName}
                autoComplete="email"
                required
              />
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="password" className="text-zinc-200">
                  New password
                </Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClassName}
                  autoComplete="new-password"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password" className="text-zinc-200">
                  Confirm password
                </Label>
                <Input
                  id="confirm-password"
                  type="password"
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={inputClassName}
                  autoComplete="new-password"
                  required
                />
              </div>
            </>
          )}
          {error && <p className="text-sm text-red-300">{error}</p>}
          {notice && <p className="text-sm text-emerald-300">{notice}</p>}
          <Button
            type="submit"
            className="h-10 w-full cursor-pointer !bg-zinc-100 !text-zinc-900 transition-all duration-200 ease-out hover:-translate-y-0.5 hover:scale-[1.01] hover:!bg-white hover:!text-zinc-900 hover:shadow-[0_10px_24px_-16px_rgba(255,255,255,0.75)]"
            disabled={loading}
          >
            {loading
              ? "Loading..."
              : mode === "request"
              ? "Send reset link"
              : "Update password"}
          </Button>
          <p className="text-center text-sm text-zinc-400">
            <Link href="/login" className="text-zinc-200 underline-offset-4 hover:underline">
              Back to log in
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}

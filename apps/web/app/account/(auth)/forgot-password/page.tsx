"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { forgotPasswordSchema, type ForgotPasswordInput } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordReset } from "@/lib/customer-auth";
import { ApiError } from "@/lib/api-client";
import { useHydrated } from "@/hooks/use-hydrated";

export default function ForgotPasswordPage() {
  const hydrated = useHydrated();
  const [serverError, setServerError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({ resolver: zodResolver(forgotPasswordSchema) });

  async function onSubmit(values: ForgotPasswordInput) {
    setServerError(null);
    try {
      await requestPasswordReset(values);
      setSent(true);
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Something went wrong, please try again");
    }
  }

  if (sent) {
    return (
      <div>
        <h1 className="mb-1 font-display ui-page-title text-ink-900">Check your email</h1>
        <p className="text-sm text-ink-500">
          If an account exists for that email, we&apos;ve sent a link to reset your password.
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-1 font-display ui-page-title text-ink-900">Forgot password</h1>
      <p className="mb-6 text-sm text-ink-500">Enter your email and we&apos;ll send you a reset link.</p>

      <form onSubmit={handleSubmit(onSubmit)} method="post" className="space-y-4">
        <div>
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            autoFocus
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "email-error" : undefined}
            {...register("email")}
          />
          {errors.email && (
            <p id="email-error" className="mt-1 text-xs text-danger-600">
              {errors.email.message}
            </p>
          )}
        </div>

        {serverError && (
          <p role="alert" aria-live="polite" className="text-sm text-danger-600">
            {serverError}
          </p>
        )}

        <Button type="submit" variant="brass" className="w-full" disabled={!hydrated || isSubmitting}>
          {isSubmitting ? "Sending…" : "Send reset link"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-ink-500">
        <Link href="/account/login" className="text-ink-700 underline hover:text-ink-900">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}

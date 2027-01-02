"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useSearchParams } from "next/navigation";
import { customerLoginSchema, type CustomerLoginInput, type Customer } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { PasswordInput } from "@/components/account/password-input";
import { GoogleSignIn } from "@/components/account/google-sign-in";
import { PhoneOtpForm } from "@/components/account/phone-otp-form";
import { AuthModeToggle } from "@/components/account/auth-mode-toggle";
import { enterSignedIn, loginCustomer, loginWithGoogle } from "@/lib/customer-auth";
import { mergeGuestWishlist } from "@/lib/wishlist-merge";
import { ApiError } from "@/lib/api-client";
import { useHydrated } from "@/hooks/use-hydrated";

export default function AccountLoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

type Mode = "email" | "phone";

function LoginForm() {
  const hydrated = useHydrated();
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<Mode>("email");
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CustomerLoginInput>({
    resolver: zodResolver(customerLoginSchema),
    defaultValues: { rememberMe: true },
  });

  async function goToAccount() {
    // Awaited so a redirect straight back to /wishlist (e.g. from the "sign in" prompt on that
    // page) shows the merged items immediately rather than a stale, still-empty server list.
    await mergeGuestWishlist();
    enterSignedIn(searchParams.get("next"));
  }

  async function onSubmit(values: CustomerLoginInput) {
    setServerError(null);
    try {
      await loginCustomer(values);
      goToAccount();
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Login failed, please try again");
    }
  }

  function onAltSuccess(_customer: Customer) {
    goToAccount();
  }

  async function onGoogleCredential(idToken: string) {
    const { customer } = await loginWithGoogle({ idToken });
    onAltSuccess(customer);
  }

  // Middleware sends signed-out visitors here with ?next=<the page they were trying to reach>
  // whenever they hit a protected /account route directly — explaining why they landed here
  // closes the loop instead of showing the same generic copy as someone who just clicked "Sign in".
  const cameFromRedirect = Boolean(searchParams.get("next"));

  return (
    <div>
      <h1 className="mb-1 font-display ui-page-title text-ink-900">Sign in</h1>
      <p className="mb-6 text-sm text-ink-500">
        {cameFromRedirect ? "Sign in to continue." : "Access your orders, addresses, and wishlist."}
      </p>

      <GoogleSignIn onCredential={onGoogleCredential} onError={setServerError} />
      {serverError && (
        <p role="alert" aria-live="polite" className="mt-3 text-sm text-danger-600">
          {serverError}
        </p>
      )}

      <AuthModeToggle mode={mode} onChange={setMode} />

      {mode === "phone" ? (
        <PhoneOtpForm onSuccess={onAltSuccess} />
      ) : (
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

          <div>
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <Link href="/account/forgot-password" className="text-xs text-ink-700 underline hover:text-ink-900">
                Forgot password?
              </Link>
            </div>
            <PasswordInput
              id="password"
              autoComplete="current-password"
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? "password-error" : undefined}
              {...register("password")}
            />
            {errors.password && (
              <p id="password-error" className="mt-1 text-xs text-danger-600">
                {errors.password.message}
              </p>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm text-ink-700">
            <Checkbox {...register("rememberMe")} />
            Remember me
          </label>

          <Button type="submit" variant="brass" className="w-full" disabled={!hydrated || isSubmitting}>
            {isSubmitting ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-ink-500">
        New here?{" "}
        <Link href="/account/register" className="text-ink-700 underline hover:text-ink-900">
          Create an account
        </Link>
      </p>
      {/* Most orders are placed without an account: those shoppers have nothing to sign in to, only an order to find. */}
      <p className="mt-2 text-center text-sm text-ink-500">
        Ordered without an account?{" "}
        <Link href="/track-order" className="text-ink-700 underline hover:text-ink-900">
          Track your order
        </Link>
      </p>
    </div>
  );
}

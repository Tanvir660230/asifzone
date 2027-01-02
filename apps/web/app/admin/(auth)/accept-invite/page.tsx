"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter, useSearchParams } from "next/navigation";
import { acceptAdminInviteSchema, type AcceptAdminInviteInput } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/account/password-input";
import { PasswordStrengthMeter } from "@/components/account/password-strength-meter";
import { acceptAdminInvite } from "@/lib/auth";
import { ApiError } from "@/lib/api-client";
import { UiText } from "@/components/ui/ui-text";

export default function AcceptInvitePage() {
  return (
    <Suspense>
      <AcceptInviteForm />
    </Suspense>
  );
}

function AcceptInviteForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<AcceptAdminInviteInput>({
    resolver: zodResolver(acceptAdminInviteSchema),
    defaultValues: { token },
  });

  const password = watch("password") ?? "";

  async function onSubmit(values: AcceptAdminInviteInput) {
    setServerError(null);
    try {
      await acceptAdminInvite(values);
      router.replace("/admin/dashboard");
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Something went wrong, please try again");
    }
  }

  if (!token) {
    return (
      <div>
        <h1 className="mb-1 font-display text-2xl text-fg"><UiText>Invalid invite link</UiText></h1>
        <p className="text-sm text-fg-muted">
          <UiText>This link is missing its token. Ask whoever invited you to send a new one from{" "}
          <Link href="/admin/team" className="text-fg underline hover:text-fg">
            <UiText>Team</UiText>
          </Link>.</UiText>
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="mb-1 font-display text-2xl text-fg"><UiText>Set your password</UiText></h1>
      <p className="mb-6 text-sm text-fg-muted"><UiText>You&rsquo;ve been invited to the store console. Choose a password to finish setting up your account.</UiText></p>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <input type="hidden" {...register("token")} />

        <div>
          <Label htmlFor="password">Password</Label>
          <PasswordInput id="password" autoComplete="new-password" {...register("password")} />
          <PasswordStrengthMeter password={password} />
          {errors.password && <p className="ui-field-error">{errors.password.message}</p>}
        </div>

        {serverError && <p className="text-sm text-danger-fg">{serverError}</p>}

        <Button type="submit" variant="brass" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? "Setting up…" : "Set password & sign in"}
        </Button>
      </form>
    </div>
  );
}

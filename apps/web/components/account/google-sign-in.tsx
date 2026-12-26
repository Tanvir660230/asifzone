"use client";

import { useEffect, useState } from "react";
import { isInAppBrowser } from "@/lib/in-app-browser";
import { publicRuntimeConfig } from "@/lib/runtime-config";
import { GoogleButton } from "./google-button";
import { OrDivider } from "./or-divider";

/** "Continue with Google" and the divider under it, for a customer. Left out where it can't work: no client id on this
 * store, or a shopper inside the Facebook or TikTok app, whom Google turns away after they have tapped. */
export function GoogleSignIn({ onCredential, onError }: { onCredential: (idToken: string) => Promise<void>; onError: (message: string) => void }) {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => setBlocked(isInAppBrowser(navigator.userAgent)), []);
  if (!publicRuntimeConfig().googleClientId || blocked) return null;
  return (
    <>
      <GoogleButton onCredential={onCredential} onError={onError} />
      <OrDivider />
    </>
  );
}

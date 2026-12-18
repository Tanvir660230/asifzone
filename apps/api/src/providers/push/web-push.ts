import webpush from "web-push";
import { env } from "../../config/env";
import { logger } from "../../lib/observability/logger";

// Read per send (Settings › Integrations can change the keys without a restart) and passed per call, never set globally.
const vapidConfigured = () => Boolean(env.webPush.publicKey && env.webPush.privateKey);

/** Phase 12 W6 (contract P-3): a push send is bounded. web-push's own `timeout` option is only a socket-idle timeout, so the
 * total is bounded with the same Promise.race pattern providers/email/resend.ts uses. Push is best-effort marketing, so
 * 10 s (shorter than the 20 s transactional providers) is enough. */
export const PUSH_TIMEOUT_MS = 10_000;

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushInput {
  subscription: PushSubscriptionKeys;
  title: string;
  body: string;
  url?: string;
  /** Extra fields for the service worker (public/sw.js), e.g. a call notification's kind and tag. */
  data?: Record<string, unknown>;
  /** Drop the message if the device is not reached in this many seconds (a ring is worthless a minute later). */
  ttlSeconds?: number;
  urgency?: "very-low" | "low" | "normal" | "high";
}

// No WEB_PUSH_* VAPID keys configured yet (generate with `npx web-push generate-vapid-keys`):
// log instead of sending, same fallback spirit as providers/email/resend.ts and providers/sms/bulksmsbd.ts.
export async function sendPush({ subscription, title, body, url, data, ttlSeconds, urgency }: PushInput): Promise<void> {
  if (!vapidConfigured()) {
    logger.info(`[push] (dev mode, not actually sent) To: ${subscription.endpoint} | ${title}`);
    return;
  }

  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`[push] send timed out after ${PUSH_TIMEOUT_MS} ms`);
      err.name = "TimeoutError";
      reject(err);
    }, PUSH_TIMEOUT_MS);
  });
  await Promise.race([
    webpush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      },
      JSON.stringify({ ...data, title, body, url }),
      {
        timeout: PUSH_TIMEOUT_MS,
        ...(ttlSeconds !== undefined ? { TTL: ttlSeconds } : {}),
        ...(urgency ? { urgency } : {}),
        vapidDetails: { subject: `mailto:${env.webPush.contactEmail}`, publicKey: env.webPush.publicKey, privateKey: env.webPush.privateKey },
      },
    ),
    timeout,
  ]).finally(() => clearTimeout(timer));
}

/** A fresh VAPID key pair (Settings › Integrations › Web push). */
export function generateVapidKeys(): { publicKey: string; privateKey: string } {
  return webpush.generateVAPIDKeys();
}

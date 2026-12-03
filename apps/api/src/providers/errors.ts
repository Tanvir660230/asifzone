import { AppError } from "../lib/app-error";

/**
 * Provider error vocabulary (Phase 12 W2). Moved verbatim from the provider modules so that application code (outbox
 * processor, courier service, logger classification) can recognise them without importing a concrete provider.
 * `retryable` is read by domain/outbox/processor.ts.
 */

/** A failed send. `retryable` separates "try again later" (network, timeout, HTTP 5xx/429) from the provider actively
 * rejecting the message (invalid number, bad sender id, credentials) — which no retry will fix (Phase 8 retry policy). */
export class SmsProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "SmsProviderError";
  }
}

/** A failed send; `retryable` is false when the provider rejected the request itself (validation, domain, credentials). */
export class MailProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "MailProviderError";
  }
}

/** A failed TikTok Events API send. `retryable` is true for network failures, HTTP 5xx/429 and TikTok's rate-limit code;
 * any other TikTok error code (bad token, bad payload) is permanent. */
export class TikTokApiError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "TikTokApiError";
  }
}

/** Thrown for a failed send. `retryable` separates "try again later" (network, timeout, 5xx, 429,
 * Meta's own is_transient flag) from a payload/credential problem that no retry will ever fix. */
export class MetaApiError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "MetaApiError";
  }
}

/** A booking whose result we can't know: the request timed out, the connection dropped, or Steadfast answered 5xx —
 * it may or may not have created the consignment. The caller keeps its booking claim (no automatic re-booking) and the
 * order is flagged for an operator to check Steadfast before retrying (Phase 9 D-4). */
export class CourierOutcomeUnknownError extends AppError {
  readonly outcomeUnknown = true;
  constructor(message: string) {
    super(502, message, { code: "COURIER_OUTCOME_UNKNOWN" });
    this.name = "CourierOutcomeUnknownError";
  }
}

/** The courier answered HTTP 429: stop calling it for now. `retryAfterMs` is its Retry-After when it sent one. A sweep that
 * meets this stops and leaves the rest due for its next run; it is never recorded against the parcel as a sync failure. */
export class CourierRateLimitedError extends AppError {
  constructor(readonly retryAfterMs: number | null) {
    super(429, "Steadfast is limiting requests right now — try again in a minute", { code: "COURIER_RATE_LIMITED" });
    this.name = "CourierRateLimitedError";
  }
}

/** A capability was used while its provider is explicitly disabled (`SMS_PROVIDER=none`, `COURIER_PROVIDER=none`, a
 * gateway missing from `PAYMENT_GATEWAYS`, …). Never retryable, never a fake success: the caller sees a clear 400. */
export class ProviderNotConfiguredError extends AppError {
  readonly retryable = false;
  constructor(
    readonly capability: string,
    readonly envVar: string,
  ) {
    super(400, `${capability} is not configured for this store (${envVar})`, { code: "PROVIDER_NOT_CONFIGURED", capability });
    this.name = "ProviderNotConfiguredError";
  }
}

/** Startup configuration problem. The message names environment variables only — never a value. */
export class ProviderConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Provider configuration invalid:\n- ${problems.join("\n- ")}`);
    this.name = "ProviderConfigError";
  }
}

/** A failed Google Data Manager API request. `retryable` is true for network failures and Google's transient statuses
 * (UNAVAILABLE, DEADLINE_EXCEEDED, INTERNAL, ABORTED, RESOURCE_EXHAUSTED per minute); a rejected request (bad field,
 * permission, unknown conversion action) is permanent — Data Manager fails the whole request, so resending it can't help. */
export class GoogleDataManagerError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "GoogleDataManagerError";
  }
}

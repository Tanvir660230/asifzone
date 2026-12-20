import type { PickupRequestInput } from "./courier/steadfast";
import type { OtherCourierRecord } from "@clothing-brand/shared";
/**
 * Capability interfaces (Phase 12 W2, docs/history/PHASE_12_IMPLEMENTATION_CONTRACT.md §8, §16).
 *
 * Application and domain code depends on these — never on a concrete provider module. Each interface exposes exactly
 * what today's providers actually do (the capability matrix), nothing aspirational:
 * - payment gateways have no refund API (refunds are ledger-only), SSLCommerz validates by val_id, EPS verifies by
 *   merchant transaction id;
 * - the courier has no cancel and no lookup-by-invoice;
 * - the server-event sinks send only Purchase events (Meta Conversions API, TikTok Events API).
 *
 * Provider-shaped types (Steadfast's consignment, the gateways' validation results) are re-exported as types only:
 * they describe data, they do not couple a caller to an implementation.
 */
import type { MetaServerEvent } from "../lib/meta/capi";
import type { MessagingChannel, MessagingEvent } from "./events/meta-messaging";
import type { TikTokContentItem, TikTokServerEvent } from "./events/tiktok-events";
import type { GoogleConversionEvent } from "./events/google-data-manager";
import type { CreateConsignmentInput, SteadfastBulkResultItem, SteadfastConsignment, SteadfastFraudCheck } from "./courier/steadfast";
import type { MailInput } from "./email/resend";
import type { EpsCheck, EpsValidationResult, InitEpsSessionParams } from "./payment/eps";
import type { InitSessionParams, SslValidationResult } from "./payment/sslcommerz";
import type { PushInput } from "./push/web-push";
import type { SmsInput } from "./sms/bulksmsbd";
import type { CampaignSpendDay } from "./ads/meta-insights";
import type { PageConversation, RawTemplate, TemplateSend } from "./social/meta-graph";
import type { CourierProviderId, EmailProviderId, PaymentGatewayKey, PushProviderId, SmsProviderId } from "./selection";

export type { CreateConsignmentInput, SteadfastBulkResultItem, SteadfastConsignment, SteadfastFraudCheck };
export type { MailInput, PushInput, SmsInput, EpsValidationResult, SslValidationResult };

// ── Messaging ──────────────────────────────────────────────────────────────────────────────────

export interface SmsSender {
  readonly id: SmsProviderId;
  /** OTP, transactional and campaign SMS — one message to one number. */
  send(message: SmsInput): Promise<void>;
  /** The account's balance (BDT) for Finance › SMS — never throws; not ok when it can't be read. */
  balance(): Promise<{ ok: true; balance: number } | { ok: false; reason: string }>;
}

export interface EmailSender {
  readonly id: EmailProviderId;
  send(message: MailInput): Promise<void>;
}

export interface PushSender {
  readonly id: PushProviderId;
  send(message: PushInput): Promise<void>;
}

// ── Courier ────────────────────────────────────────────────────────────────────────────────────

export interface CourierProvider {
  readonly id: CourierProviderId;
  /** Throws CourierOutcomeUnknownError when the booking may or may not exist (Phase 9 claim stays held). */
  createShipment(input: CreateConsignmentInput): Promise<SteadfastConsignment>;
  createShipments(inputs: CreateConsignmentInput[]): Promise<SteadfastBulkResultItem[]>;
  statusByConsignment(consignmentId: string): Promise<string>;
  /** The status of the parcel the courier holds for this invoice, or null when it holds none. */
  statusByInvoice(invoice: string): Promise<string | null>;
  balance(): Promise<number>;
  deliveryScore(phone: string): Promise<SteadfastFraudCheck>;
  /** The cross-courier look-up (Pathao, Paperfly, CarryBee) is connected. */
  otherCouriersReady(): boolean;
  /** A phone's parcels with the other couriers; null = not connected, or no usable answer. Never throws. */
  otherCouriers(phone: string): Promise<OtherCourierRecord[] | null>;
  /** Owner's books §3.2: the courier's payouts, and one payout with its parcels — raw, parsed by the finance side. */
  payouts(): Promise<unknown>;
  payout(id: string): Promise<unknown>;
  /** Courier costs: the merchant's return requests (read only), parsed by domain/shipments/courier-evidence.ts. */
  returnRequests(): Promise<unknown>;
  /** Courier bridge (docs/COURIER_BRIDGE.md): a parcel's full history, the police stations, and two asks — raw answers. */
  trackings(invoice: string): Promise<unknown>;
  policeStations(): Promise<unknown>;
  requestPickup(input: PickupRequestInput): Promise<unknown>;
  requestReturn(input: { consignmentId: string; reason: string }): Promise<unknown>;
}

// ── Server-side analytics events ───────────────────────────────────────────────────────────────

export interface ServerEventSink {
  readonly id: "meta";
  /** Configured and allowed to send from this environment (Meta's own gate, unchanged). */
  enabled(): boolean;
  send(event: MetaServerEvent): Promise<{ eventsReceived: number }>;
}

/** Meta Conversions API for Business Messaging (providers/events/meta-messaging.ts): a purchase made in a chat. */
export interface MessagingEventSink {
  readonly id: "meta-messaging";
  enabled(channel: MessagingChannel): boolean;
  send(event: MessagingEvent): Promise<{ eventsReceived: number }>;
}

export type { TikTokContentItem, TikTokServerEvent };

export interface TikTokServerEventSink {
  readonly id: "tiktok";
  /** Configured and allowed to send from this environment (same rule as Meta). */
  enabled(): boolean;
  send(event: TikTokServerEvent): Promise<void>;
}

export type { GoogleConversionEvent };

/** Google Ads offline conversions (delivered orders) through the Data Manager API. */
export interface GoogleConversionSink {
  readonly id: "google";
  /** Configured and allowed to reach Google from this process. */
  enabled(): boolean;
  /** Outside production the request is validate-only (`validateOnly: true` in the result). */
  send(event: GoogleConversionEvent): Promise<{ requestId: string; validateOnly: boolean }>;
}

// ── Payment gateways ───────────────────────────────────────────────────────────────────────────

/** The online `PaymentMethod` values (DB truth, unchanged). COD has no gateway. */
export type OnlineGatewayId = "SSLCOMMERZ" | "EPS_PG";

/** One parameter object both gateways accept today (payment.service builds it once). */
export type GatewaySessionParams = InitSessionParams & InitEpsSessionParams;

export interface GatewaySession {
  gatewayUrl: string;
  providerTransactionId: string;
}

export interface PaymentGateway {
  readonly id: OnlineGatewayId;
  readonly key: PaymentGatewayKey;
  createSession(params: GatewaySessionParams): Promise<GatewaySession>;
}

export interface SslcommerzGateway extends PaymentGateway {
  readonly id: "SSLCOMMERZ";
  /** SSLCommerz's validator API, by val_id (success/fail/IPN callbacks). */
  validate(valId: string): Promise<SslValidationResult | null>;
}

export interface EpsGateway extends PaymentGateway {
  readonly id: "EPS_PG";
  /** EPS's verify API, by merchant transaction id (callbacks and the reconciliation cron). */
  verify(merchantTransactionId: string): Promise<EpsValidationResult | null>;
  /** The same lookup, telling "EPS has no such payment" apart from "EPS did not answer" (the expiry sweep). */
  check(merchantTransactionId: string): Promise<EpsCheck>;
}

export interface GatewayById {
  SSLCOMMERZ: SslcommerzGateway;
  EPS_PG: EpsGateway;
}

export interface PaymentGateways {
  /** Enabled for new sessions by PAYMENT_GATEWAYS (the store's own on/off toggles in StoreSetting still apply on top). */
  enabled(id: OnlineGatewayId): boolean;
  /** For a NEW payment session: throws ProviderNotConfiguredError when the gateway is not enabled for this store. */
  forNewSession<K extends OnlineGatewayId>(id: K): GatewayById[K];
  /** For callbacks / verification / reconciliation of sessions that already exist: always the adapter, so a session
   * created before a configuration change can still settle. */
  adapter<K extends OnlineGatewayId>(id: K): GatewayById[K];
}

/** The one mapping from an order's payment method to its gateway (formerly an inline ternary at each call site). EPS_PG
 * → EPS, every other online method → SSLCommerz, exactly as before. */
export function gatewayIdForPaymentMethod(paymentMethod: string): OnlineGatewayId {
  return paymentMethod === "EPS_PG" ? "EPS_PG" : "SSLCOMMERZ";
}

/** Social Inbox replies through Meta (WhatsApp Cloud API, Messenger, Instagram, Page comments). Each send returns Meta's
 * id for the message it created. */
export interface SocialMessenger {
  whatsApp(to: string, body: string): Promise<string>;
  /** Messenger or Instagram (both through the Facebook Page). */
  direct(recipientId: string, body: string, opts: { humanAgentTag: boolean }): Promise<string>;
  commentReply(commentId: string, body: string): Promise<string>;
  privateReply(commentId: string, body: string): Promise<string>;
  /** Never throws; null when unknown. */
  profileName(channel: "MESSENGER" | "INSTAGRAM", userId: string): Promise<string | null>;
  /** A WhatsApp approved-template message (the only kind allowed after the 24-hour window). Returns Meta's id. */
  whatsAppTemplate(to: string, template: TemplateSend): Promise<string>;
  /** The WhatsApp account's approved templates. */
  approvedTemplates(): Promise<RawTemplate[]>;
  /** Import past chats: the Page's Messenger / Instagram conversations updated since a date (20 latest messages each). */
  pageConversations(platform: "messenger" | "instagram", since: Date): Promise<PageConversation[]>;
  /** Connect WhatsApp: the server-side half of Meta's Embedded Signup. */
  whatsAppSignup: {
    exchangeCode(code: string): Promise<string>;
    phoneNumbers(wabaId: string, token: string): Promise<Array<{ id: string; display: string | null }>>;
    subscribe(wabaId: string, token: string): Promise<void>;
    register(phoneNumberId: string, token: string, pin: string): Promise<void>;
    syncBusinessApp(phoneNumberId: string, token: string, syncType: "smb_app_state_sync" | "history"): Promise<void>;
  };
}

// ── The bundle the registry hands out ─────────────────────────────────────────────────────────

/** Owner's books §5.2: an ad platform's daily spend per campaign (read-only). */
export interface AdSpendSource {
  readonly id: "meta" | "tiktok";
  /** The platform the campaigns it creates are marked with. */
  readonly platform: "META" | "TIKTOK";
  configured(): boolean;
  /** The connected ad account ids (Meta act_…, TikTok advertiser ids). */
  adAccounts(): string[];
  /** The tax the platform bills on top of the spend it reports (Meta VAT, TikTok sales tax), percent; 0 when not set. */
  taxPercent(): number;
  campaignDays(adAccountId: string, since: string, until: string): Promise<CampaignSpendDay[]>;
}

export interface Providers {
  social: SocialMessenger;
  sms: SmsSender;
  email: EmailSender;
  push: PushSender;
  courier: CourierProvider;
  serverEvents: ServerEventSink;
  messagingEvents: MessagingEventSink;
  tiktokServerEvents: TikTokServerEventSink;
  googleConversions: GoogleConversionSink;
  payments: PaymentGateways;
  adSpend: AdSpendSource;
  tiktokAdSpend: AdSpendSource;
}

/** OWNER view for admin/ops: booleans and credential variable NAMES only (never a value). */
export interface ProviderStatusEntry {
  capability: "payments" | "sms" | "email" | "push" | "courier" | "serverEvents";
  provider: string;
  enabled: boolean;
  credentialsPresent: boolean;
  /** Selected AND credentials present — whether the UI offers this capability's actions (Phase 12 D-4). */
  available: boolean;
  /** Names of the credential variables still unset (e.g. "STEADFAST_SECRET_KEY"). */
  missingCredentials: string[];
}

export type { AlternateCourierId, AlternateBookingInput, CourierArea } from "./courier/alternate-courier";

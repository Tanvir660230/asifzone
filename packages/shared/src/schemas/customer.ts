import { z } from "zod";
import { bdPhoneSchema, nullableBdPhone, nullableEmail, nullableString, paginationQuerySchema } from "./common";
import { BD_DIVISIONS } from "../country/bd";
import { ownFieldFilterSchema } from "../own-fields";

export const customerRegisterSchema = z.object({
  name: z.string().min(1, "Enter your name").max(200),
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(8, "Use at least 8 characters"),
  phone: nullableBdPhone(),
});

export const customerLoginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(8, "Use at least 8 characters"),
  // Defaults to today's persistent (7-day) session when omitted — explicitly `false` is the one
  // that changes anything, shortening the session to browser-close rather than the other way round.
  rememberMe: z.boolean().optional(),
});

export const googleLoginSchema = z.object({
  idToken: z.string().min(1),
});

export const requestOtpSchema = z.object({
  phone: bdPhoneSchema(),
});

export const verifyOtpSchema = z.object({
  phone: bdPhoneSchema(),
  code: z.string().length(6, "Enter the 6-digit code"),
  // Only required the first time a new phone number verifies — an existing customer's phone
  // logs in without them.
  name: z.string().min(1, "Enter your name").max(200).optional(),
  email: z.string().email("Enter a valid email address").optional(),
});

export const verifyEmailSchema = z.object({
  token: z.string().min(1),
});

export const updateCustomerSchema = z.object({
  name: z.string().min(1, "Enter your name").max(200).optional(),
  phone: nullableBdPhone(),
  smsMarketingOptIn: z.boolean().optional(),
  emailMarketingOptIn: z.boolean().optional(),
});

/** Verifies the one-click unsubscribe link sent in every marketing campaign email — see
 * lib/token-hash.ts's signPayload, used statelessly (no DB-stored token, so it never expires). */
export const unsubscribeEmailSchema = z.object({
  customerId: z.string().min(1),
  token: z.string().min(1),
});

export const addressSchema = z.object({
  label: nullableString(50),
  fullName: z.string().min(1, "Enter a full name").max(200),
  phone: bdPhoneSchema(),
  division: z.enum(BD_DIVISIONS),
  district: z.string().min(1, "Choose a district").max(120),
  area: z.string().min(1, "Choose an area / thana").max(120),
  addressLine: z.string().min(1, "Enter the house/road details").max(500),
  isDefault: z.boolean().default(false),
});

export const createAddressSchema = addressSchema;
export const updateAddressSchema = addressSchema.partial();

export const forgotPasswordSchema = z.object({
  email: z.string().email("Enter a valid email address"),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8, "Use at least 8 characters"),
});

/** Phase 11 (BD-11.1): verify a phone for the signed-in customer — the account's current phone, or a new login phone. */
export const phoneVerificationRequestSchema = z.object({
  phone: bdPhoneSchema(),
});

export const phoneVerificationConfirmSchema = z.object({
  phone: bdPhoneSchema(),
  code: z.string().length(6, "Enter the 6-digit code"),
});

/** Phase 11 (BD-11.3): a signed-in customer sets or changes their password; the current one is required when one exists. */
export const changeCustomerPasswordSchema = z.object({
  currentPassword: z.string().min(1).optional(),
  newPassword: z.string().min(8, "Use at least 8 characters"),
});

/** Phase 11 (BD-11.6 a): follow the emailed link that proves ownership of an existing account's email. */
export const confirmCustomerClaimSchema = z.object({
  token: z.string().min(1),
});

export const customerTagEnum = z.enum([
  "NEW",
  "REPEAT",
  "VIP",
  "HIGH_SPENDER",
  "INACTIVE",
  "SUSPICIOUS",
  "COD_RISK",
  "BLOCKED",
]);

export const customerListQuerySchema = paginationQuerySchema.extend({
  // Also matches against the customer's order numbers (see listCustomersAdmin) — an admin searching
  // an order ID from a support chat should land on the customer, not have to go via the Orders page.
  search: z.string().min(1).max(200).optional(),
  tag: customerTagEnum.optional(),
  // One of the store's own tags (docs/OWN_TAGS.md), by id — `tag` above is a computed one.
  ownTag: z.string().min(1).max(40).optional(),
  ownField: ownFieldFilterSchema.optional(),
  district: z.string().min(1).max(120).optional(),
  noOrders: z.enum(["true", "false"]).optional(),
  // "Last order within N days" — powers the Last 30/90 Days smart filters.
  lastOrderDays: z.coerce.number().int().positive().optional(),
  minSpend: z.coerce.number().nonnegative().optional(),
  minOrders: z.coerce.number().int().nonnegative().optional(),
  // totalSpent/totalOrders/lastOrderAt are the CustomerFact read model's columns (Blueprint V2 PERF-01) — sorted in SQL by
  // listCustomersAdmin; ties sort newest first.
  sortBy: z.enum(["name", "createdAt", "totalSpent", "totalOrders", "lastOrderAt"]).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
});

/** Admin-created customer — e.g. someone who messaged on Facebook/WhatsApp instead of ordering
 * through the storefront. Phone is required (it's how the admin actually knows this person and how
 * they'd be reached for delivery), email is optional. Deduped against existing customers by
 * phone/email in customer.service.ts's createCustomerAdmin, same as guest checkout. */
export const createCustomerAdminSchema = z.object({
  name: z.string().min(1, "Enter a name").max(200),
  phone: bdPhoneSchema(),
  email: nullableEmail(),
  adminNotes: nullableString(2000),
});

export const adjustRewardPointsSchema = z.object({
  points: z.number().int().refine((v) => v !== 0, "Point adjustment cannot be zero"),
  reason: z.string().max(200).optional(),
});

export const updateCustomerAdminFieldsSchema = z.object({
  adminNotes: nullableString(2000),
  isBlocked: z.boolean().optional(),
  codRisk: z.boolean().optional(),
});

export const sendAdHocSmsSchema = z.object({
  body: z.string().min(1).max(1000),
});

export type CustomerRegisterInput = z.infer<typeof customerRegisterSchema>;
export type PhoneVerificationRequestInput = z.infer<typeof phoneVerificationRequestSchema>;
export type PhoneVerificationConfirmInput = z.infer<typeof phoneVerificationConfirmSchema>;
export type ChangeCustomerPasswordInput = z.infer<typeof changeCustomerPasswordSchema>;
export type ConfirmCustomerClaimInput = z.infer<typeof confirmCustomerClaimSchema>;
export type CustomerLoginInput = z.infer<typeof customerLoginSchema>;
export type GoogleLoginInput = z.infer<typeof googleLoginSchema>;
export type RequestOtpInput = z.infer<typeof requestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type CreateAddressInput = z.infer<typeof createAddressSchema>;
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type CustomerListQuery = z.infer<typeof customerListQuerySchema>;
export type CustomerTag = z.infer<typeof customerTagEnum>;
export type AdjustRewardPointsInput = z.infer<typeof adjustRewardPointsSchema>;
export type UnsubscribeEmailInput = z.infer<typeof unsubscribeEmailSchema>;
export type UpdateCustomerAdminFieldsInput = z.infer<typeof updateCustomerAdminFieldsSchema>;
export type CreateCustomerAdminInput = z.infer<typeof createCustomerAdminSchema>;
export type SendAdHocSmsInput = z.infer<typeof sendAdHocSmsSchema>;

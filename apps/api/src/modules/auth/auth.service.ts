import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { googleOAuthClient } from "../../lib/google-oauth";
import { ADMIN_ROLES, adminLanguageOf, permissionsForAdmin, permissionsForRole, type AdminLoginInput, type AdminRoleName, type AdminPhoneLineInput, type CreateAdminInviteInput, type UpdateAdminInput } from "@clothing-brand/shared";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { signAccessToken, signTwoStepChallenge, verifyTwoStepChallenge } from "../../lib/jwt";
import { checkCode } from "./two-step.service";
import { PERMISSION_FIELDS } from "../../domain/auth/authorization";
import { chosenRole } from "./own-roles.service";
import { renderEmailLayout } from "../../lib/email-template";
import { hashToken } from "../../lib/token-hash";
import { env } from "../../config/env";
import { getProviders } from "../../providers/registry";
import { MailProviderError } from "../../providers/errors";
import { captureError } from "../../lib/observability/error-capture";
import { sealIntegrationValue } from "../../lib/secret-box";
import { sipPasswordField } from "../phone-calls/staff-line.service";


const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** No plaintext hashes to this — compared against on every login for an email that isn't
 * registered, so a failed login takes the same ~50-100ms bcrypt.compare cost whether or not the
 * account exists. Without this, the early-return-on-not-found path is measurably faster than the
 * wrong-password path, letting an attacker enumerate valid admin emails via response timing. */
const DUMMY_PASSWORD_HASH = bcrypt.hashSync("no-account-has-this-password", 10);

/** An own role as the console shows it: its name, never its ticks (those are `permissions`). */
const ownRoleName = (r: { id: string; name: string } | null) => (r ? { id: r.id, name: r.name } : null);

/** Signing in reads the own role too, so the console is told the same powers the API enforces. */
const withOwnRole = { ownRole: PERMISSION_FIELDS.ownRole } as const;

/** What the admin console learns about the signed-in admin: its role and the permissions that role resolves to (Phase
 * 10) — the web decides visibility from `permissions`, never by comparing role strings. */
function sessionAdmin(admin: Omit<SignInAdmin, "totpEnabledAt"> & { totpEnabledAt?: Date | null }) {
  return { id: admin.id, name: admin.name, email: admin.email, role: admin.role, ownRole: ownRoleName(admin.ownRole), permissions: permissionsForAdmin(admin), twoStepEnabled: Boolean(admin.totpEnabledAt), language: adminLanguageOf(admin.language) };
}

type SignInAdmin = { id: string; name: string; email: string; role: AdminRoleName; ownRole: { id: string; name: string; permissions: string[] } | null; totpEnabledAt: Date | null; language: string | null };

/** The session for an admin who has passed every step. */
async function issueSession(admin: SignInAdmin, userAgent?: string) {
  const refreshToken = await issueRefreshToken(admin.id, userAgent);
  return { accessToken: signAccessToken({ adminId: admin.id, role: admin.role }), refreshToken, admin: sessionAdmin(admin) };
}

/** After the first step: a session, or — with 2-step sign-in on — a challenge the code must come back with. */
async function afterFirstStep(admin: SignInAdmin, userAgent?: string) {
  if (admin.totpEnabledAt) return { twoStepRequired: true as const, challenge: signTwoStepChallenge(admin.id) };
  return issueSession(admin, userAgent);
}

/** The second step: the challenge from the first step plus a code from the app (or a recovery code). */
export async function completeTwoStepSignIn(challenge: string, code: string, userAgent?: string) {
  const adminId = verifyTwoStepChallenge(challenge);
  if (!adminId) throw AppError.unauthorized("This sign-in has expired — enter your password again");
  const admin = await prisma.adminUser.findUnique({ where: { id: adminId }, include: withOwnRole });
  if (!admin || !admin.isActive) throw AppError.unauthorized("This sign-in has expired — enter your password again");
  if (!(await checkCode(admin.id, code))) throw AppError.unauthorized("That code didn't match — try the newest code in your app");
  return issueSession(admin, userAgent);
}

function generateOpaqueToken(): string {
  return crypto.randomBytes(40).toString("hex");
}

/** Issues a new opaque refresh token and stores only its hash — the raw value is never persisted, so a
 * DB leak can't be replayed as a live session. */
async function issueRefreshToken(adminId: string, userAgent?: string, replacesId?: string) {
  const raw = generateOpaqueToken();
  const token = await prisma.refreshToken.create({
    data: {
      adminId,
      tokenHash: hashToken(raw),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      userAgent: userAgent ?? null,
    },
  });
  if (replacesId) {
    await prisma.refreshToken.update({ where: { id: replacesId }, data: { revokedAt: new Date(), replacedById: token.id } });
  }
  return raw;
}

export async function loginAdmin(input: AdminLoginInput, userAgent?: string) {
  const admin = await prisma.adminUser.findUnique({ where: { email: input.email }, include: withOwnRole });
  const passwordMatches = await bcrypt.compare(input.password, admin?.passwordHash ?? DUMMY_PASSWORD_HASH);
  if (!admin || !admin.isActive || !passwordMatches) throw AppError.unauthorized("Invalid email or password");
  return afterFirstStep(admin, userAgent);
}

/** Unlike the customer Google login, this never creates an AdminUser — admin accounts are
 * invite-only, so Google can only sign in someone who already has an active, invited account with a
 * matching email. First successful Google login links `googleId` for faster lookups next time. */
export async function loginAdminWithGoogle(idToken: string, userAgent?: string) {
  const googleClient = googleOAuthClient();
  if (!googleClient) {
    throw new AppError(503, "Google sign-in isn't configured — add a Google OAuth client ID in Settings › Integrations to enable it.");
  }

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken, audience: env.google.clientId });
    payload = ticket.getPayload();
  } catch {
    throw AppError.unauthorized("Invalid Google sign-in — please try again");
  }
  if (!payload?.sub || !payload.email) throw AppError.unauthorized("Invalid Google sign-in — please try again");
  return signInAdminWithGoogleIdentity({ sub: payload.sub, email: payload.email, emailVerified: payload.email_verified }, userAgent);
}

/** Phase 11 (F-27): a Google identity counts only when Google itself confirms the email (`email_verified`) — otherwise an
 * account whose Google email is unverified could be linked to the invited admin who owns that address. Admin accounts
 * stay invite-only; permissions are untouched (Phase 10). */
export async function signInAdminWithGoogleIdentity(identity: { sub: string; email: string; emailVerified?: boolean | null }, userAgent?: string) {
  if (identity.emailVerified !== true) throw AppError.unauthorized("Google couldn't confirm this email address — sign in with your password");
  const googleId = identity.sub;
  const email = identity.email.trim().toLowerCase();

  let admin = await prisma.adminUser.findUnique({ where: { googleId }, include: withOwnRole });
  if (!admin) {
    const existingByEmail = await prisma.adminUser.findUnique({ where: { email } });
    if (!existingByEmail) {
      throw AppError.unauthorized("No admin account found for this Google email");
    }
    admin = await prisma.adminUser.update({ where: { id: existingByEmail.id }, data: { googleId }, include: withOwnRole });
  }
  if (!admin.isActive) throw AppError.unauthorized("This admin account has been deactivated");
  return afterFirstStep(admin, userAgent);
}

/** Rotates the refresh token on every use (old one is marked revoked+replaced) so a stolen token that
 * gets reused after the legitimate client already rotated is detectable as reuse-of-a-revoked-token. */
export async function refreshAdminSession(rawToken: string, userAgent?: string) {
  const tokenHash = hashToken(rawToken);
  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash } });

  if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
    throw AppError.unauthorized("Session expired, please log in again");
  }

  const admin = await prisma.adminUser.findUnique({ where: { id: stored.adminId } });
  if (!admin || !admin.isActive) throw AppError.unauthorized("Session expired, please log in again");

  const newRefreshToken = await issueRefreshToken(admin.id, userAgent, stored.id);
  return {
    accessToken: signAccessToken({ adminId: admin.id, role: admin.role }),
    refreshToken: newRefreshToken,
  };
}

export async function revokeRefreshToken(rawToken: string) {
  const tokenHash = hashToken(rawToken);
  await prisma.refreshToken.updateMany({ where: { tokenHash, revokedAt: null }, data: { revokedAt: new Date() } });
}

/** "Log out of all devices" — revokes every still-active session for this admin. */
/** Ends every session of the admin; returns how many were live. */
export async function revokeAllRefreshTokens(adminId: string) {
  const { count } = await prisma.refreshToken.updateMany({ where: { adminId, revokedAt: null }, data: { revokedAt: new Date() } });
  return count;
}

/** The admin's signed-in devices (one active refresh token each — rotation revokes the old row). `current` marks the
 * session making the request, matched by its refresh cookie. */
export async function listActiveSessions(adminId: string, currentRefreshToken?: string) {
  const currentHash = currentRefreshToken ? hashToken(currentRefreshToken) : null;
  const rows = await prisma.refreshToken.findMany({
    where: { adminId, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, tokenHash: true, userAgent: true, createdAt: true, expiresAt: true },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(({ tokenHash, ...row }) => ({ ...row, current: tokenHash === currentHash }));
}

/** Signs one of the admin's other devices out. Only their own, still-active sessions; the current one is Log out. */
export async function revokeSession(adminId: string, sessionId: string, currentRefreshToken?: string) {
  const session = await prisma.refreshToken.findFirst({
    where: { id: sessionId, adminId, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, tokenHash: true },
  });
  if (!session) throw AppError.notFound("Session not found");
  if (currentRefreshToken && session.tokenHash === hashToken(currentRefreshToken)) {
    throw AppError.badRequest("That's this device — use Log out instead");
  }
  await prisma.refreshToken.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
}

/** "Sign out all other devices": every active session of this admin except the one making the request. */
export async function revokeOtherSessions(adminId: string, currentRefreshToken?: string) {
  if (!currentRefreshToken) throw AppError.badRequest("Can't tell which device this is — sign in again first");
  const { count } = await prisma.refreshToken.updateMany({
    where: { adminId, revokedAt: null, tokenHash: { not: hashToken(currentRefreshToken) } },
    data: { revokedAt: new Date() },
  });
  return count;
}

export async function getAdminById(adminId: string) {
  const admin = await prisma.adminUser.findUnique({ where: { id: adminId }, include: withOwnRole });
  if (!admin) throw AppError.notFound("Admin not found");
  return sessionAdmin(admin);
}

// --- admin management (no public registration — accounts only exist via an OWNER's invite) ---

/** What each role can do, for the invite / edit forms (Blueprint V2 security): ALL = every permission; STORE = runs the
 * store, with what it lacks; FINANCE = a books-only role, with what it holds. The web only labels these — the role map is
 * read here, never re-derived in the browser. */
export function roleCatalog() {
  const all = permissionsForRole("OWNER");
  return ADMIN_ROLES.map((role) => {
    const permissions = [...permissionsForRole(role)];
    const kind = permissions.length === all.length ? ("ALL" as const) : permissions.includes("orders.read") ? ("STORE" as const) : ("FINANCE" as const);
    return { role, kind, permissions, lacks: all.filter((p) => !permissions.includes(p)) };
  });
}

/** The team list (Administration › Team): each admin with 2-step sign-in on or off, when they were last active (a session
 * is renewed every few minutes while the console is open, so the newest session row is the last activity) and how many
 * devices are signed in now. */
export async function listAdmins() {
  const now = new Date();
  const [admins, latest, live] = await Promise.all([
    prisma.adminUser.findMany({ select: { id: true, name: true, email: true, role: true, ownRole: { select: { id: true, name: true } }, isActive: true, createdAt: true, totpEnabledAt: true, sipExtension: true, sipPassword: true }, orderBy: { createdAt: "asc" } }),
    prisma.refreshToken.groupBy({ by: ["adminId"], _max: { createdAt: true } }),
    prisma.refreshToken.groupBy({ by: ["adminId"], where: { revokedAt: null, expiresAt: { gt: now } }, _count: { _all: true } }),
  ]);
  const last = new Map(latest.map((r) => [r.adminId, r._max.createdAt]));
  const devices = new Map(live.map((r) => [r.adminId, r._count._all]));
  return admins.map(({ totpEnabledAt, sipPassword, ...a }) => ({
    ...a,
    twoStepEnabled: Boolean(totpEnabledAt),
    // Own IP Call BD line (Team page): the extension shows, the password never leaves the API.
    hasSipPassword: Boolean(sipPassword),
    lastActiveAt: last.get(a.id)?.toISOString() ?? null,
    activeSessions: devices.get(a.id) ?? 0,
  }));
}

const adminListSelect = { id: true, name: true, email: true, role: true, ownRole: { select: { id: true, name: true } }, isActive: true, createdAt: true } as const;

/** Phase 10 (G-5): the store always keeps at least one active OWNER. Locks every active OWNER row first, so two owners
 * demoting / deactivating each other at the same moment can't both pass the check. */
async function assertKeepsAnActiveOwner(tx: Prisma.TransactionClient, targetId: string, losesOwnerStatus: boolean) {
  if (!losesOwnerStatus) return;
  const owners = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "AdminUser" WHERE role = 'OWNER' AND "isActive" = true FOR UPDATE`;
  if (owners.some((o) => o.id === targetId) && owners.length <= 1) {
    throw AppError.conflict("The store must keep at least one active owner");
  }
}

/** Returns the admin as it was and as it is now — the controller records both in the audit trail. */
export async function setAdminActive(adminId: string, requestingAdminId: string, isActive: boolean) {
  if (adminId === requestingAdminId && !isActive) {
    throw AppError.badRequest("You can't deactivate your own account");
  }
  const result = await prisma.$transaction(async (tx) => {
    const before = await tx.adminUser.findUnique({ where: { id: adminId }, select: adminListSelect });
    if (!before) throw AppError.notFound("Admin not found");
    await assertKeepsAnActiveOwner(tx, adminId, before.role === "OWNER" && before.isActive && !isActive);
    const admin = await tx.adminUser.update({ where: { id: adminId }, data: { isActive }, select: adminListSelect });
    return { before, admin };
  });
  if (!isActive) await revokeAllRefreshTokens(adminId);
  return result;
}

export async function updateAdmin(adminId: string, requestingAdminId: string, input: UpdateAdminInput) {
  if (adminId === requestingAdminId && (input.ownRoleId || (input.role && input.role !== "OWNER"))) {
    throw AppError.badRequest("You can't change your own role away from owner");
  }

  const { role: _role, ownRoleId: _ownRoleId, ...rest } = input;
  const data: { name?: string; email?: string; role?: AdminRoleName; ownRoleId?: string | null } = { ...rest, ...(await chosenRole(input)) };
  if (input.email) {
    const email = input.email.trim().toLowerCase();
    const existing = await prisma.adminUser.findUnique({ where: { email } });
    if (existing && existing.id !== adminId) {
      throw AppError.conflict("An admin account with this email already exists");
    }
    data.email = email;
  }

  return prisma.$transaction(async (tx) => {
    const before = await tx.adminUser.findUnique({ where: { id: adminId }, select: adminListSelect });
    if (!before) throw AppError.notFound("Admin not found");
    await assertKeepsAnActiveOwner(tx, adminId, before.role === "OWNER" && before.isActive && data.role !== undefined && data.role !== "OWNER");
    const admin = await tx.adminUser.update({ where: { id: adminId }, data, select: adminListSelect });
    return { before, admin };
  });
}

/** OWNER sets a teammate's password directly — no email round-trip needed, unlike the invite flow.
 * Revokes every existing session for that account, same as any other password change: a session
 * issued under the old password shouldn't outlive it. */
export async function setAdminPassword(adminId: string, password: string) {
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.adminUser.update({ where: { id: adminId }, data: { passwordHash } });
  await revokeAllRefreshTokens(adminId);
}

export async function listAdminInvites() {
  return prisma.adminInvite.findMany({
    where: { acceptedAt: null },
    select: { id: true, name: true, email: true, role: true, ownRole: { select: { id: true, name: true } }, expiresAt: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
}

/** Creates the invite and emails its link. The link is also returned: the inviter may pass it on themselves (WhatsApp),
 * and must when the email can't go out — a mail provider rejecting the message (e.g. a sending domain that isn't verified
 * yet, so only the account owner's address is accepted) leaves a valid invite, not a 500. Other errors still throw. */
export async function createAdminInvite(input: CreateAdminInviteInput, invitedById: string): Promise<{ acceptUrl: string; emailSent: boolean }> {
  const email = input.email.trim().toLowerCase();
  if (await prisma.adminUser.findUnique({ where: { email } })) {
    throw AppError.conflict("An admin account with this email already exists");
  }

  const chosen = await chosenRole(input);
  const token = crypto.randomBytes(32).toString("hex");
  await prisma.adminInvite.create({
    data: {
      email,
      name: input.name,
      role: chosen.role ?? input.role,
      ownRoleId: chosen.ownRoleId ?? null,
      tokenHash: hashToken(token),
      invitedById,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    },
  });

  const acceptUrl = `${env.webOrigin}/admin/accept-invite?token=${token}`;
  try {
    await sendInviteEmail(email, input.role, acceptUrl);
  } catch (err) {
    if (!(err instanceof MailProviderError)) throw err;
    captureError(err, { msg: "[auth] admin invite email not sent — the link is shown to the inviter instead" });
    return { acceptUrl, emailSent: false };
  }
  return { acceptUrl, emailSent: true };
}

async function sendInviteEmail(email: string, role: AdminRoleName, acceptUrl: string) {
  await getProviders().email.send({
    to: email,
    subject: "You've been invited to the admin console",
    html: await renderEmailLayout({
      bodyHtml: `
        <p style="margin:0 0 8px;font-size:18px;font-weight:600;">You're invited</p>
        <p style="margin:0;">You've been invited as ${role === "OWNER" ? "an owner" : "a staff member"} on the admin console. Set your password to get started — this link expires in 7 days.</p>
      `,
      ctaLabel: "Accept invite",
      ctaUrl: acceptUrl,
    }),
  });
}

export async function revokeAdminInvite(inviteId: string) {
  await prisma.adminInvite.deleteMany({ where: { id: inviteId, acceptedAt: null } });
}

export async function acceptAdminInvite(token: string, password: string) {
  const tokenHash = hashToken(token);
  const invite = await prisma.adminInvite.findUnique({ where: { tokenHash } });

  if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
    throw AppError.badRequest("This invite link is invalid or has expired");
  }
  if (await prisma.adminUser.findUnique({ where: { email: invite.email } })) {
    throw AppError.conflict("An admin account with this email already exists");
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const [admin] = await prisma.$transaction([
    prisma.adminUser.create({
      data: { name: invite.name, email: invite.email, passwordHash, role: invite.role, ownRoleId: invite.ownRoleId },
      select: { id: true, name: true, email: true, language: true, ...PERMISSION_FIELDS },
    }),
    prisma.adminInvite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } }),
  ]);

  const refreshToken = await issueRefreshToken(admin.id);
  return { accessToken: signAccessToken({ adminId: admin.id, role: admin.role }), refreshToken, admin: sessionAdmin(admin) };
}

/** Team › Phone line: an admin's own IP Call BD extension for the browser softphone (read by
 * modules/phone-calls/staff-line.service.ts). Writes only the two SIP columns — never role, active or sign-in. `null`
 * clears the line (the store line applies again); an omitted password keeps the saved one. */
export async function setAdminPhoneLine(adminId: string, input: AdminPhoneLineInput): Promise<{ sipExtension: string | null; hasSipPassword: boolean }> {
  const admin = await prisma.adminUser.findUnique({ where: { id: adminId }, select: { id: true } });
  if (!admin) throw AppError.notFound("Admin not found");
  const clear = input.extension === null || input.password === null;
  const data = clear
    ? { sipExtension: null, sipPassword: null }
    : { sipExtension: input.extension, ...(input.password ? { sipPassword: sealIntegrationValue(sipPasswordField(adminId), input.password) } : {}) };
  const row = await prisma.adminUser.update({ where: { id: adminId }, data, select: { sipExtension: true, sipPassword: true } });
  return { sipExtension: row.sipExtension, hasSipPassword: Boolean(row.sipPassword) };
}

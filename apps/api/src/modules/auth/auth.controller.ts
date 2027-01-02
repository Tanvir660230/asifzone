import crypto from "node:crypto";
import type { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import { readStatusWords } from "@clothing-brand/shared";
import { asyncHandler } from "../../lib/async-handler";
import { AppError } from "../../lib/app-error";
import { accessTokenCookieOptions, refreshTokenCookieOptions, csrfTokenCookieOptions } from "../../lib/cookies";
import * as authService from "./auth.service";
import * as twoStep from "./two-step.service";
import * as ownRoles from "./own-roles.service";
import { getSettings } from "../settings/settings.service";
import { recordAudit } from "../../lib/audit";

type AuditedAdmin = { role: string; ownRole: { id: string; name: string } | null; isActive: boolean };

/** Phase 10 (G-7): admin-account changes are audited with the exact before/after, in place of the generic row. */
function auditAdminChange(req: Request, res: Response, action: string, before: AuditedAdmin, after: AuditedAdmin) {
  const said = (a: AuditedAdmin) => ({ role: a.role, ...(a.ownRole ? { ownRole: a.ownRole.name } : {}), isActive: a.isActive });
  res.locals.auditHandled = true;
  recordAudit({
    adminId: req.admin!.adminId,
    action,
    entityType: "admins",
    entityId: req.params.id ?? null,
    ipAddress: req.ip ?? null,
    metadata: { before: said(before), after: said(after) },
  });
}

function issueCsrfCookie(res: Response) {
  res.cookie("csrf_token", crypto.randomBytes(24).toString("hex"), csrfTokenCookieOptions);
}

type SignInResult = Awaited<ReturnType<typeof authService.loginAdmin>>;

/** A finished sign-in sets the session cookies; one waiting for its 2-step code returns the challenge and sets nothing. */
function sendSignIn(res: Response, result: SignInResult) {
  if ("twoStepRequired" in result) {
    res.json({ twoStepRequired: true, challenge: result.challenge });
    return;
  }
  issueCsrfCookie(res);
  res
    .cookie("access_token", result.accessToken, accessTokenCookieOptions)
    .cookie("refresh_token", result.refreshToken, refreshTokenCookieOptions)
    .json({ admin: result.admin });
}

export const login = asyncHandler(async (req: Request, res: Response) => {
  sendSignIn(res, await authService.loginAdmin(req.body, req.headers["user-agent"]));
});

export const googleLogin = asyncHandler(async (req: Request, res: Response) => {
  sendSignIn(res, await authService.loginAdminWithGoogle(req.body.idToken, req.headers["user-agent"]));
});

/** The 2-step code after the password or Google. */
export const loginTwoStep = asyncHandler(async (req: Request, res: Response) => {
  sendSignIn(res, await authService.completeTwoStepSignIn(req.body.challenge, req.body.code, req.headers["user-agent"]));
});

export const twoStepSetup = asyncHandler(async (req: Request, res: Response) => {
  const settings = await getSettings();
  res.locals.auditHandled = true; // the secret must never reach the audit trail
  res.json(await twoStep.startSetup(req.admin!.adminId, settings.storeName || "Store Console"));
});

export const twoStepEnable = asyncHandler(async (req: Request, res: Response) => {
  const result = await twoStep.enable(req.admin!.adminId, req.body.code);
  // Sessions signed in before it was on (one may be someone else's) end now; this device stays signed in.
  const current = req.cookies?.refresh_token as string | undefined;
  if (current) await authService.revokeOtherSessions(req.admin!.adminId, current);
  else await authService.revokeAllRefreshTokens(req.admin!.adminId);
  res.locals.auditHandled = true;
  recordAudit({ adminId: req.admin!.adminId, action: "admins.two_step_on", entityType: "admins", entityId: req.admin!.adminId, ipAddress: req.ip ?? null });
  res.json(result);
});

export const twoStepDisable = asyncHandler(async (req: Request, res: Response) => {
  await twoStep.disable(req.admin!.adminId, req.body.code);
  res.locals.auditHandled = true;
  recordAudit({ adminId: req.admin!.adminId, action: "admins.two_step_off", entityType: "admins", entityId: req.admin!.adminId, ipAddress: req.ip ?? null });
  res.status(204).send();
});

/** An owner resets a teammate's 2-step sign-in (lost phone, no recovery codes); their sessions end too. */
export const resetAdminTwoStep = asyncHandler(async (req: Request, res: Response) => {
  await twoStep.reset(req.params.id!);
  await authService.revokeAllRefreshTokens(req.params.id!);
  res.locals.auditHandled = true;
  recordAudit({ adminId: req.admin!.adminId, action: "admins.two_step_reset", entityType: "admins", entityId: req.params.id!, ipAddress: req.ip ?? null });
  res.status(204).send();
});

/** An owner signs a teammate out of every device (a lost phone, someone leaving). */
export const revokeAdminSessions = asyncHandler(async (req: Request, res: Response) => {
  const revoked = await authService.revokeAllRefreshTokens(req.params.id!);
  res.locals.auditHandled = true;
  recordAudit({ adminId: req.admin!.adminId, action: "admins.sessions_revoked", entityType: "admins", entityId: req.params.id!, ipAddress: req.ip ?? null, metadata: { revoked } });
  res.json({ revoked });
});

export const logout = asyncHandler(async (req: Request, res: Response) => {
  const refreshToken = req.cookies?.refresh_token as string | undefined;
  if (refreshToken) await authService.revokeRefreshToken(refreshToken);
  res.clearCookie("access_token").clearCookie("refresh_token").clearCookie("csrf_token").status(204).send();
});

export const logoutAllDevices = asyncHandler(async (req: Request, res: Response) => {
  await authService.revokeAllRefreshTokens(req.admin!.adminId);
  res.clearCookie("access_token").clearCookie("refresh_token").clearCookie("csrf_token").status(204).send();
});

export const sessions = asyncHandler(async (req: Request, res: Response) => {
  res.json({ sessions: await authService.listActiveSessions(req.admin!.adminId, req.cookies?.refresh_token as string | undefined) });
});

/** Sign out every other device (Account › Active sessions); this one stays signed in. */
export const revokeOtherSessions = asyncHandler(async (req: Request, res: Response) => {
  const revoked = await authService.revokeOtherSessions(req.admin!.adminId, req.cookies?.refresh_token as string | undefined);
  res.locals.auditHandled = true;
  recordAudit({ adminId: req.admin!.adminId, action: "sessions.revoke_others", entityType: "sessions", entityId: null, ipAddress: req.ip ?? null, metadata: { revoked } });
  res.json({ revoked });
});

/** Sign one of my other devices out (Account › Active sessions). */
export const revokeSession = asyncHandler(async (req: Request, res: Response) => {
  await authService.revokeSession(req.admin!.adminId, req.params.id!, req.cookies?.refresh_token as string | undefined);
  res.locals.auditHandled = true;
  recordAudit({ adminId: req.admin!.adminId, action: "sessions.revoke", entityType: "sessions", entityId: req.params.id!, ipAddress: req.ip ?? null });
  res.status(204).send();
});

export const refresh = asyncHandler(async (req: Request, res: Response) => {
  const refreshToken = req.cookies?.refresh_token as string | undefined;
  if (!refreshToken) throw AppError.unauthorized("Login required");

  let session: Awaited<ReturnType<typeof authService.refreshAdminSession>>;
  try {
    session = await authService.refreshAdminSession(refreshToken, req.headers["user-agent"]);
  } catch (err) {
    // A revoked, expired or reused refresh token: drop the dead cookies, or the web (which treats "has a refresh cookie"
    // as signed in) bounces between the login page and the dashboard.
    if (err instanceof AppError && err.statusCode === 401) res.clearCookie("access_token").clearCookie("refresh_token").clearCookie("csrf_token");
    throw err;
  }
  const { accessToken, refreshToken: newRefreshToken } = session;
  issueCsrfCookie(res);
  res
    .cookie("access_token", accessToken, accessTokenCookieOptions)
    .cookie("refresh_token", newRefreshToken, refreshTokenCookieOptions)
    .json({ ok: true });
});

export const me = asyncHandler(async (req: Request, res: Response) => {
  const [admin, settings] = await Promise.all([authService.getAdminById(req.admin!.adminId), getSettings()]);
  // What this store calls its order statuses (docs/STATUS_NAMES.md): every page needs it, so it comes with the sign-in.
  res.json({ admin, orderStatusWords: readStatusWords(settings.orderStatusWords) });
});

export const listAdmins = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ admins: await authService.listAdmins(), roles: authService.roleCatalog(), ...(await ownRoles.listOwnRoles()) });
});

export const setAdminActive = asyncHandler(async (req: Request, res: Response) => {
  const { before, admin } = await authService.setAdminActive(req.params.id!, req.admin!.adminId, req.body.isActive);
  auditAdminChange(req, res, admin.isActive ? "admins.activate" : "admins.deactivate", before, admin);
  res.json({ admin });
});

export const updateAdmin = asyncHandler(async (req: Request, res: Response) => {
  const { before, admin } = await authService.updateAdmin(req.params.id!, req.admin!.adminId, req.body);
  auditAdminChange(req, res, before.role !== admin.role || before.ownRole?.id !== admin.ownRole?.id ? "admins.role_change" : "admins.update", before, admin);
  res.json({ admin });
});

// Roles the store makes itself (docs/OWN_ROLES.md). Audited with what its people gained and lost.
function auditOwnRole(req: Request, res: Response, action: string, entityId: string, metadata: Prisma.InputJsonObject) {
  res.locals.auditHandled = true;
  recordAudit({ adminId: req.admin!.adminId, action: `own_roles.${action}`, entityType: "own_roles", entityId, ipAddress: req.ip ?? null, metadata });
}

export const createOwnRole = asyncHandler(async (req: Request, res: Response) => {
  const role = await ownRoles.createOwnRole(req.body);
  auditOwnRole(req, res, "create", role.id, { name: role.name, basedOn: role.basedOn, permissions: role.permissions });
  res.status(201).json({ role });
});

export const updateOwnRole = asyncHandler(async (req: Request, res: Response) => {
  const { role, renamedFrom, added, removed } = await ownRoles.updateOwnRole(req.params.id!, req.body);
  auditOwnRole(req, res, "update", role.id, { name: role.name, renamedFrom, added, removed, people: role.people });
  res.json({ role });
});

export const deleteOwnRole = asyncHandler(async (req: Request, res: Response) => {
  const { name } = await ownRoles.deleteOwnRole(req.params.id!);
  auditOwnRole(req, res, "delete", req.params.id!, { name });
  res.status(204).send();
});

export const setAdminPassword = asyncHandler(async (req: Request, res: Response) => {
  await authService.setAdminPassword(req.params.id!, req.body.password);
  res.status(204).send();
});

export const listAdminInvites = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ invites: await authService.listAdminInvites() });
});

export const createAdminInvite = asyncHandler(async (req: Request, res: Response) => {
  const { acceptUrl, emailSent } = await authService.createAdminInvite(req.body, req.admin!.adminId);
  res.status(201).json({ message: emailSent ? "Invite sent." : "Invite created, but the email couldn't be sent.", emailSent, acceptUrl });
});

export const revokeAdminInvite = asyncHandler(async (req: Request, res: Response) => {
  await authService.revokeAdminInvite(req.params.id!);
  res.status(204).send();
});

export const acceptAdminInvite = asyncHandler(async (req: Request, res: Response) => {
  const { accessToken, refreshToken, admin } = await authService.acceptAdminInvite(req.body.token, req.body.password);
  issueCsrfCookie(res);
  res
    .cookie("access_token", accessToken, accessTokenCookieOptions)
    .cookie("refresh_token", refreshToken, refreshTokenCookieOptions)
    .status(201)
    .json({ admin });
});

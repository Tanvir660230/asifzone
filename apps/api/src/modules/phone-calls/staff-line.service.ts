import type { AdminPhoneLineInput } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { openIntegrationValue, sealIntegrationValue } from "../../lib/secret-box";

/** An admin's own IP Call BD line (Team page). The password is sealed and bound to the admin, so a row copied onto another
 * admin does not open. */
const field = (adminId: string) => `SIP_PASSWORD:${adminId}`;

export async function setAdminPhoneLine(adminId: string, input: AdminPhoneLineInput): Promise<{ sipExtension: string | null; hasSipPassword: boolean }> {
  const admin = await prisma.adminUser.findUnique({ where: { id: adminId }, select: { id: true } });
  if (!admin) throw AppError.notFound("Admin not found");
  const clear = input.extension === null || input.password === null;
  const data = clear
    ? { sipExtension: null, sipPassword: null }
    : { sipExtension: input.extension, ...(input.password ? { sipPassword: sealIntegrationValue(field(adminId), input.password) } : {}) };
  const row = await prisma.adminUser.update({ where: { id: adminId }, data, select: { sipExtension: true, sipPassword: true } });
  return { sipExtension: row.sipExtension, hasSipPassword: Boolean(row.sipPassword) };
}

/** The admin's own extension and password when both are set and the password opens; otherwise null (store line). */
export async function adminOwnLine(adminId: string): Promise<{ extension: string; password: string } | null> {
  const row = await prisma.adminUser.findUnique({ where: { id: adminId }, select: { sipExtension: true, sipPassword: true } });
  if (!row?.sipExtension || !row.sipPassword) return null;
  const password = openIntegrationValue(field(adminId), row.sipPassword);
  return password ? { extension: row.sipExtension, password } : null;
}

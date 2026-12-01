import { prisma } from "../../config/prisma";
import { openIntegrationValue } from "../../lib/secret-box";

/** An admin's own IP Call BD line (Team page), read side. It is written by modules/auth/auth.service.ts setAdminPhoneLine
 * — every AdminUser write lives there (architecture guard). The password is sealed and bound to the admin, so a row
 * copied onto another admin does not open. */
export const sipPasswordField = (adminId: string) => `SIP_PASSWORD:${adminId}`;

/** The admin's own extension and password when both are set and the password opens; otherwise null (store line). */
export async function adminOwnLine(adminId: string): Promise<{ extension: string; password: string } | null> {
  const row = await prisma.adminUser.findUnique({ where: { id: adminId }, select: { sipExtension: true, sipPassword: true } });
  if (!row?.sipExtension || !row.sipPassword) return null;
  const password = openIntegrationValue(sipPasswordField(adminId), row.sipPassword);
  return password ? { extension: row.sipExtension, password } : null;
}

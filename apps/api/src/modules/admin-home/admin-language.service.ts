import { type AdminLanguage } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";

/** This admin's own language for the Store Console (docs/ADMIN_LANGUAGE.md). Read back with "who am I" (/api/auth/me). */
export async function saveAdminLanguage(adminId: string, language: AdminLanguage): Promise<AdminLanguage> {
  await prisma.adminUser.update({ where: { id: adminId }, data: { language: language === "en" ? null : language } });
  return language;
}

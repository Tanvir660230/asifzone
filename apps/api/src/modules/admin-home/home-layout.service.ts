import { arrangeHome, homeLayoutSchema, type HomeLayout } from "@clothing-brand/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";

/** This admin's own Home (docs/HOME_LAYOUT.md); null = the built-in one, also when what is stored can't be read. */
export async function getHomeLayout(adminId: string): Promise<HomeLayout | null> {
  const row = await prisma.adminUser.findUnique({ where: { id: adminId }, select: { homeLayout: true } });
  const parsed = homeLayoutSchema.safeParse(row?.homeLayout);
  return parsed.success ? parsed.data : null;
}

/** Saves only what Home knows: unknown and repeated cards are dropped, and a card that can't be hidden isn't. */
export async function saveHomeLayout(adminId: string, layout: HomeLayout | null): Promise<HomeLayout | null> {
  const cards = layout ? arrangeHome(layout) : null;
  const next = cards ? { order: cards.map((c) => c.id), hidden: cards.filter((c) => c.hidden).map((c) => c.id) } : null;
  await prisma.adminUser.update({ where: { id: adminId }, data: { homeLayout: next ?? Prisma.DbNull } });
  return next;
}

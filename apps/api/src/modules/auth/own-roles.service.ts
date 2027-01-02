import { Prisma } from "@prisma/client";
import {
  NEVER_IN_OWN_ROLE, OWN_ROLES_MAX, OWN_ROLE_PERMISSIONS, PERMISSION_NEEDS, ownRolePermissions,
  type AdminRoleName, type CreateOwnRoleInput, type OwnRoleBase, type OwnRoleView, type Permission, type UpdateOwnRoleInput,
} from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";

/** Team › Roles (docs/OWN_ROLES.md): roles the store makes itself. What one allows is read in one place, permissionsForAdmin. */

const openInvite = () => ({ acceptedAt: null, expiresAt: { gt: new Date() } });
const include = () => ({ _count: { select: { admins: true, invites: { where: openInvite() } } } }) satisfies Prisma.OwnRoleInclude;
type Row = Prisma.OwnRoleGetPayload<{ include: ReturnType<typeof include> }>;

const view = (r: Row): OwnRoleView => ({
  id: r.id, name: r.name, basedOn: r.basedOn as OwnRoleBase, permissions: ownRolePermissions(r.permissions), people: r._count.admins, invites: r._count.invites,
});
const nameKey = (name: string) => name.trim().toLowerCase();
const isCode = (err: unknown, code: string) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === code;

/** The store's roles, and what one may be made of: the web draws the ticks from this and derives nothing itself. */
export async function listOwnRoles() {
  const rows = await prisma.ownRole.findMany({ include: include(), orderBy: { name: "asc" } });
  return { ownRoles: rows.map(view), ownRoleChoices: { permissions: OWN_ROLE_PERMISSIONS, needs: PERMISSION_NEEDS, never: NEVER_IN_OWN_ROLE } };
}

export async function createOwnRole(input: CreateOwnRoleInput): Promise<OwnRoleView> {
  if ((await prisma.ownRole.count()) >= OWN_ROLES_MAX) throw AppError.badRequest(`At most ${OWN_ROLES_MAX} roles of your own`);
  return saved(() => prisma.ownRole.create({ data: { name: input.name, nameKey: nameKey(input.name), basedOn: input.basedOn, permissions: ownRolePermissions(input.permissions) }, include: include() }));
}

/** The role as it is now, with what its people gained and lost (for the audit trail). */
export async function updateOwnRole(id: string, input: UpdateOwnRoleInput): Promise<{ role: OwnRoleView; renamedFrom: string | null; added: Permission[]; removed: Permission[] }> {
  const before = await prisma.ownRole.findUnique({ where: { id } });
  if (!before) throw AppError.notFound("That role is gone");
  const was = ownRolePermissions(before.permissions);
  const role = await saved(() => prisma.ownRole.update({ where: { id }, data: { name: input.name, nameKey: nameKey(input.name), permissions: ownRolePermissions(input.permissions) }, include: include() }));
  return {
    role,
    renamedFrom: before.name === role.name ? null : before.name,
    added: role.permissions.filter((p) => !was.includes(p)),
    removed: was.filter((p) => !role.permissions.includes(p)),
  };
}

/** Refused while anyone has the role or can still accept an invite with it: without it they'd get the fuller built-in role. */
export async function deleteOwnRole(id: string): Promise<{ name: string }> {
  const role = await prisma.ownRole.findUnique({ where: { id }, include: include() });
  if (!role) throw AppError.notFound("That role is gone");
  const inUse = () => AppError.conflict(`${role.name} is still in use. Give its people another role, and remove its invites, first`);
  if (role._count.admins || role._count.invites) throw inUse();
  try {
    await prisma.$transaction([
      prisma.adminInvite.updateMany({ where: { ownRoleId: id, NOT: openInvite() }, data: { ownRoleId: null } }),
      prisma.ownRole.delete({ where: { id } }),
    ]);
  } catch (err) {
    // Given to somebody in the meantime: the database refuses it too.
    if (isCode(err, "P2003")) throw inUse();
    throw err;
  }
  return { name: role.name };
}

async function saved(write: () => Promise<Row>): Promise<OwnRoleView> {
  try {
    return view(await write());
  } catch (err) {
    if (isCode(err, "P2002")) throw AppError.conflict("There is already a role with that name");
    throw err;
  }
}

/** The role an invite or an edit asks for. An own role brings the built-in one it was copied from; naming only a built-in
 * role takes an own one off; naming neither changes nothing. */
export async function chosenRole(input: { role?: AdminRoleName; ownRoleId?: string | null }): Promise<{ role?: AdminRoleName; ownRoleId?: string | null }> {
  if (input.ownRoleId) {
    const own = await prisma.ownRole.findUnique({ where: { id: input.ownRoleId }, select: { id: true, basedOn: true } });
    if (!own) throw AppError.badRequest("That role is gone. Pick another one");
    return { role: own.basedOn, ownRoleId: own.id };
  }
  return input.role ? { role: input.role, ownRoleId: null } : {};
}

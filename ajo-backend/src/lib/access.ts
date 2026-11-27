import { prisma } from './prisma';
import { HttpError } from './errors';

export async function assertGroupMember(groupId: string, userId: string) {
  const m = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId } } });
  if (!m) throw new HttpError(403, 'You are not a member of this group');
  return m;
}

export async function assertGroupActive(groupId: string) {
  const group = await prisma.communityGroup.findUnique({ where: { id: groupId }, select: { id: true, archivedAt: true } });
  if (!group) throw new HttpError(404, 'Group not found');
  if (group.archivedAt) throw new HttpError(410, 'This group has been archived');
}

export async function assertGroupAdmin(groupId: string, userId: string, allowPlatformAdmin = false, role?: string) {
  const g = await prisma.communityGroup.findUnique({ where: { id: groupId } });
  if (!g) throw new HttpError(404, 'Group not found');
  if (g.archivedAt) throw new HttpError(410, 'This group has been archived');
  if (g.adminId !== userId && !(allowPlatformAdmin && role === 'ADMIN')) {
    throw new HttpError(403, 'Only the group admin can do this');
  }
  return g;
}

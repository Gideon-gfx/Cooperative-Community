import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { HttpError } from '../../lib/errors';
import { assertGroupMember } from '../../lib/access';
import { audit } from '../../lib/audit';
import { safeEmail, safeSmsAndEmail } from '../../lib/notify';
import { objectId } from '../../lib/validators';
import { authenticate } from '../../middleware/auth.middleware';

export const disputesRouter = Router();
disputesRouter.use(authenticate);

const PLATFORM_DISPUTE_EMAIL = 'theccajo@gmail.com';

disputesRouter.post('/', async (req, res) => {
  const b = z
    .object({
      groupId: objectId, ajoPoolId: objectId.optional(), scheduleId: objectId.optional(), foodPoolId: objectId.optional(),
      kind: z.enum(['PAYOUT_NOT_RECEIVED', 'PAYMENT_NOT_RECORDED', 'WRONG_AMOUNT', 'FOOD_QUALITY', 'FOOD_SHORTFALL', 'COLLECTOR_CONDUCT', 'OTHER']),
      description: z.string().min(5).max(600),
    })
    .parse(req.body);
  await assertGroupMember(b.groupId, req.user!.id);
  const group = await prisma.communityGroup.findUniqueOrThrow({ where: { id: b.groupId }, include: { admin: true } });
  const dispute = await prisma.dispute.create({ data: { ...b, raisedById: req.user!.id } });
  await safeSmsAndEmail(
    group.admin.phoneNumber,
    group.admin.email,
    `Dispute raised in ${group.name}`,
    `A member raised a dispute in "${group.name}": ${b.kind.replace(/_/g, ' ').toLowerCase()}. Please review it in ÀJỌ app.`,
  );
  await safeEmail(
    PLATFORM_DISPUTE_EMAIL,
    'ÀJỌ dispute needs review',
    `A new dispute was raised. Reference: ${dispute.id}. Category: ${b.kind.replace(/_/g, ' ').toLowerCase()}. Open the admin dashboard to review and respond.`,
  );
  await audit(req.user!.id, 'DISPUTE_RAISED', 'Dispute', dispute.id, { kind: b.kind });
  res.status(201).json({ dispute });
});

/** Collectors see their group's disputes, members see their own, and platform admins see unresolved disputes. */
disputesRouter.get('/', async (req, res) => {
  const q = z.object({ groupId: objectId.optional() }).parse(req.query);
  const me = req.user!;
  let where: Prisma.DisputeWhereInput;
  if (q.groupId) {
    const group = await prisma.communityGroup.findUnique({ where: { id: q.groupId } });
    if (!group) throw new HttpError(404, 'Group not found');
    await assertGroupMember(q.groupId, me.id);
    where = group.adminId === me.id || me.role === 'ADMIN' ? { groupId: q.groupId } : { groupId: q.groupId, raisedById: me.id };
  } else if (me.role === 'ADMIN') where = { status: { in: ['OPEN', 'ESCALATED'] } };
  else where = { raisedById: me.id };
  const disputes = await prisma.dispute.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 });
  const [names, groups] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: disputes.map((d) => d.raisedById) } }, select: { id: true, fullName: true } }),
    prisma.communityGroup.findMany({ where: { id: { in: disputes.map((d) => d.groupId) } }, select: { id: true, name: true } }),
  ]);
  res.json({
    disputes: disputes.map((d) => ({
      ...d,
      raisedByName: names.find((n) => n.id === d.raisedById)?.fullName,
      groupName: groups.find((g) => g.id === d.groupId)?.name,
    })),
  });
});

/** Any group member involved can take a dispute above the collector, to the platform admin. */
disputesRouter.post('/:id/escalate', async (req, res) => {
  const d = await prisma.dispute.findUnique({ where: { id: String(req.params.id) } });
  if (!d) throw new HttpError(404, 'Dispute not found');
  if (d.raisedById !== req.user!.id) throw new HttpError(403, 'Only the person who raised it can escalate');
  if (d.status === 'RESOLVED') throw new HttpError(409, 'Already resolved');
  const updated = await prisma.dispute.update({ where: { id: d.id }, data: { status: 'ESCALATED' } });
  const admins = await prisma.user.findMany({ where: { role: 'ADMIN' } });
  for (const a of admins) await safeSmsAndEmail(a.phoneNumber, a.email, 'ÀJỌ dispute escalated', 'ÀJỌ: a dispute was escalated and needs review.');
  await safeEmail(
    PLATFORM_DISPUTE_EMAIL,
    'ÀJỌ dispute escalated',
    `A dispute was escalated to the platform admin. Reference: ${d.id}. Open the admin dashboard to review and respond.`,
  );
  await audit(req.user!.id, 'DISPUTE_ESCALATED', 'Dispute', d.id);
  res.json({ dispute: updated });
});

disputesRouter.patch('/:id/resolve', async (req, res) => {
  const { resolution } = z.object({ resolution: z.string().min(3).max(600) }).parse(req.body);
  const d = await prisma.dispute.findUnique({ where: { id: String(req.params.id) } });
  if (!d) throw new HttpError(404, 'Dispute not found');
  const group = await prisma.communityGroup.findUniqueOrThrow({ where: { id: d.groupId } });
  const isAdmin = req.user!.role === 'ADMIN';
  if (group.adminId !== req.user!.id && !isAdmin) throw new HttpError(403, 'Only the collector or a platform admin can resolve this');
  // Once escalated, the collector can no longer close their own dispute.
  if (d.status === 'ESCALATED' && !isAdmin) throw new HttpError(403, 'This dispute was escalated to a platform admin');
  const updated = await prisma.dispute.update({ where: { id: d.id }, data: { status: 'RESOLVED', resolution, resolvedById: req.user!.id, resolvedAt: new Date() } });
  // A disputed payout goes back to the recipient to confirm again.
  if (d.scheduleId) await prisma.ajoRotationSchedule.updateMany({ where: { id: d.scheduleId, status: 'DISPUTED' }, data: { status: 'COMPLETED', recipientConfirmedAt: null } });
  const raiser = await prisma.user.findUnique({ where: { id: d.raisedById } });
  await safeSmsAndEmail(raiser?.phoneNumber, raiser?.email, 'Your ÀJỌ dispute was resolved', `Your ÀJỌ dispute was resolved: ${resolution}`);
  await audit(req.user!.id, 'DISPUTE_RESOLVED', 'Dispute', d.id);
  res.json({ dispute: updated });
});

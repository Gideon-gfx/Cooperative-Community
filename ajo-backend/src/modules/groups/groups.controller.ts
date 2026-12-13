import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { assertPilotLimits } from '../payments/custody.service';
import { objectId } from '../../lib/validators';
import { HttpError } from '../../lib/errors';
import { COUNTRIES, normalizePhone } from '../../lib/phone';
import { getCollectorStats, getTrust } from '../../services/trust.service';
import { assertGroupActive, assertGroupAdmin, assertGroupMember } from '../../lib/access';
import { authenticate, roleGuard } from '../../middleware/auth.middleware';
import { safeEmail } from '../../lib/notify';

export const groupsRouter = Router();
groupsRouter.use(authenticate);

async function pollWithTallies(pollId: string, userId?: string) {
  const poll = await prisma.groupPoll.findUnique({
    where: { id: pollId },
    include: { options: { include: { _count: { select: { votes: true } } } } },
  });
  if (!poll) return null;
  const myVote = userId ? await prisma.pollVote.findUnique({ where: { pollId_userId: { pollId, userId } } }) : null;
  const options = poll.options.map((o) => ({ id: o.id, label: o.label, value: o.value, votes: o._count.votes }));
  const closed = poll.status === 'CLOSED' || (poll.closesAt !== null && poll.closesAt < new Date());
  const max = Math.max(0, ...options.map((o) => o.votes));
  return {
    id: poll.id,
    groupId: poll.groupId,
    title: poll.title,
    pollType: poll.pollType,
    status: closed ? 'CLOSED' : poll.status,
    closesAt: poll.closesAt,
    options,
    totalVotes: options.reduce((s, o) => s + o.votes, 0),
    myVoteOptionId: myVote?.pollOptionId ?? null,
    winner: closed && max > 0 ? options.find((o) => o.votes === max) ?? null : null,
  };
}

async function createGroupJoinRequest(groupId: string, requestedById: string, country: string, rawPhone: string) {
  const phone = normalizePhone(rawPhone, country);
  if (!phone) return { kind: 'invalid' as const };

  const user = await prisma.user.findFirst({ where: { phoneNumber: phone } });
  if (!user) return { kind: 'unregistered' as const };

  const membership = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId: user.id } } });
  if (membership) return { kind: 'member' as const, fullName: user.fullName };

  const existing = await prisma.groupJoinRequest.findUnique({ where: { groupId_userId: { groupId, userId: user.id } } });
  if (existing?.status === 'PENDING') return { kind: 'pending' as const, requestId: existing.id, fullName: user.fullName };

  const request = await prisma.groupJoinRequest.upsert({
    where: { groupId_userId: { groupId, userId: user.id } },
    create: { groupId, userId: user.id, requestedById },
    update: { requestedById, status: 'PENDING', createdAt: new Date(), respondedAt: null },
  });
  return { kind: 'requested' as const, requestId: request.id, fullName: user.fullName };
}

async function hydrateMessages(messages: any[], userId: string, members: { userId: string; joinedAt: Date }[], visibleSince: Date) {
  const replyIds = [...new Set(messages.map((m) => m.replyToId).filter((id): id is string => typeof id === 'string'))];
  const replies = replyIds.length
    ? await prisma.groupMessage.findMany({
        where: { id: { in: replyIds }, createdAt: { gte: visibleSince } },
        include: { sender: { select: { id: true, fullName: true } } },
      })
    : [];
  const replyById = new Map(replies.map((message) => [message.id, message]));

  return Promise.all(
    messages.map(async (m) => {
      const reply = m.replyToId ? replyById.get(m.replyToId) : undefined;
      const isDeleted = !!m.deletedAt;
      const recipientsAtSend = members.filter((member) => member.joinedAt <= m.createdAt).map((member) => member.userId);
      const recipientSet = new Set(recipientsAtSend);
      const recipients = recipientsAtSend.filter((id) => id !== m.senderId).length;
      const deliveredCount = (m.deliveredTo ?? []).filter((id: string) => id !== m.senderId && recipientSet.has(id)).length;
      const base = {
        id: m.id,
        messageType: m.messageType,
        content: isDeleted ? null : m.content,
        audioUrl: isDeleted ? null : m.audioUrl,
        waveform: isDeleted ? [] : m.waveform,
        deliveryStatus: recipients > 0 && deliveredCount >= recipients ? 'DELIVERED' : 'SENT',
        isPinned: !!m.pinnedAt,
        isDeleted,
        replyTo: reply ? {
          id: reply.id,
          senderName: reply.sender?.fullName ?? 'ÀJỌ member',
          preview: reply.deletedAt ? 'Message deleted' : reply.messageType === 'AUDIO' ? 'Voice note' : reply.content ?? 'Attachment',
          isDeleted: !!reply.deletedAt,
        } : null,
        createdAt: m.createdAt,
        sender: m.sender ? { id: m.sender.id, fullName: m.sender.fullName } : null,
      };
      if (m.messageType === 'RECEIPT' && m.refId) {
        const s = await prisma.ajoRotationSchedule.findUnique({
          where: { id: m.refId },
          include: { recipient: { select: { fullName: true } }, ajoPool: { select: { title: true, group: { select: { currency: true } } } } },
        });
        return {
          ...base,
          receipt: s && {
            scheduleId: s.id,
            poolTitle: s.ajoPool.title,
            recipientName: s.recipient.fullName,
            totalCollected: s.totalCollected,
            platformFee: s.platformFee,
            collectorFee: s.collectorFee,
            netPayout: s.netPayout,
            receiptUrl: s.receiptUrl,
            currency: s.ajoPool.group.currency,
            payoutRef: s.payoutRef,
            payoutMethod: s.payoutMethod,
            paidOutAt: s.paidOutAt,
            recipientConfirmedAt: s.recipientConfirmedAt,
            status: s.status,
          },
        };
      }
      if (m.messageType === 'POLL' && m.refId) return { ...base, poll: await pollWithTallies(m.refId, userId) };
      return base;
    }),
  );
}

async function markMessagesDelivered(groupId: string, userId: string, joinedAt: Date) {
  await prisma.groupMessage.updateMany({
    where: {
      groupId,
      createdAt: { gte: joinedAt },
      senderId: { not: null },
      NOT: [{ senderId: userId }, { deliveredTo: { has: userId } }],
    },
    data: { deliveredTo: { push: userId } },
  });
}

async function assertCanLeaveGroup(groupId: string, userId: string) {
  const [ajoParticipation, foodParticipation] = await Promise.all([
    prisma.ajoContribution.findFirst({
      where: { contributorId: userId, ajoPool: { groupId, status: 'ACTIVE' } },
      select: { id: true },
    }),
    prisma.foodPoolMember.findFirst({
      where: { userId, pool: { groupId, status: { in: ['COLLECTING', 'LOCKED', 'DISPATCHED'] } } },
      select: { id: true },
    }),
  ]);
  if (ajoParticipation || foodParticipation) {
    throw new HttpError(409, 'Complete your active pool commitments before leaving this group');
  }
}

// 6/7/8 are declared before /:id routes so "polls" isn't captured as an id.
groupsRouter.post('/polls/create', roleGuard(['COLLECTOR', 'ADMIN']), async (req, res) => {
  const body = z
    .object({
      groupId: objectId,
      title: z.string().min(3),
      pollType: z.enum(['AJO_AMOUNT', 'AJO_SCHEDULE', 'FOOD_BUDGET', 'FOOD_ITEMS']),
      options: z.array(z.object({ label: z.string().min(1), value: z.string().min(1) })).min(2),
      closesAt: z.coerce.date().optional(),
    })
    .parse(req.body);
  await assertGroupAdmin(body.groupId, req.user!.id);
  const poll = await prisma.groupPoll.create({
    data: {
      groupId: body.groupId,
      title: body.title,
      pollType: body.pollType,
      closesAt: body.closesAt,
      options: { create: body.options },
    },
  });
  await prisma.groupMessage.create({
    data: {
      groupId: body.groupId,
      senderId: req.user!.id,
      messageType: 'POLL',
      refId: poll.id,
      content: `📊 New poll: ${body.title}`,
    },
  });
  res.status(201).json({ poll: await pollWithTallies(poll.id, req.user!.id) });
});

groupsRouter.post('/polls/:id/vote', async (req, res) => {
  const { pollOptionId } = z.object({ pollOptionId: objectId }).parse(req.body);
  const poll = await prisma.groupPoll.findUnique({ where: { id: String(req.params.id) } });
  if (!poll) throw new HttpError(404, 'Poll not found');
  await assertGroupMember(poll.groupId, req.user!.id);
  await assertGroupActive(poll.groupId);
  if (poll.status !== 'OPEN' || (poll.closesAt && poll.closesAt < new Date())) throw new HttpError(400, 'Poll is closed');
  const option = await prisma.pollOption.findFirst({ where: { id: pollOptionId, pollId: poll.id } });
  if (!option) throw new HttpError(400, 'Option does not belong to this poll');
  try {
    await prisma.pollVote.create({ data: { pollId: poll.id, pollOptionId, userId: req.user!.id } });
  } catch (e: any) {
    if (e.code === 'P2002') throw new HttpError(409, 'You have already voted');
    throw e;
  }
  res.json({ poll: await pollWithTallies(poll.id, req.user!.id) });
});

groupsRouter.get('/polls/:id', async (req, res) => {
  const poll = await prisma.groupPoll.findUnique({ where: { id: String(req.params.id) } });
  if (!poll) throw new HttpError(404, 'Poll not found');
  await assertGroupMember(poll.groupId, req.user!.id);
  res.json({ poll: await pollWithTallies(poll.id, req.user!.id) });
});

groupsRouter.get('/mine', async (req, res) => {
  const memberships = await prisma.groupMember.findMany({
    where: { userId: req.user!.id },
    include: { group: { select: { id: true, name: true, adminId: true, currency: true, archivedAt: true } } },
  });
  res.json({ groups: memberships.filter((m) => !m.group.archivedAt).map(({ group }) => group) });
});

groupsRouter.post('/create', roleGuard(['COLLECTOR', 'ADMIN']), async (req, res) => {
  const body = z
    .object({ name: z.string().min(2), description: z.string().optional(), avatarUrl: z.string().url().optional(), country: z.enum(['NG', 'GH', 'KE']).default('NG') })
    .parse(req.body);
  const me = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (me!.role === 'COLLECTOR' && !me!.collectorApproved) {
    throw new HttpError(403, 'Your Collector account is awaiting admin approval');
  }
  await assertPilotLimits({ newGroup: true });
  const group = await prisma.communityGroup.create({
    data: { ...body, currency: COUNTRIES[body.country].currency, adminId: me!.id, members: { create: { userId: me!.id } } },
  });
  res.status(201).json({ group });
});

groupsRouter.delete('/:id', async (req, res) => {
  const group = await assertGroupAdmin(String(req.params.id), req.user!.id);
  const [activeAjo, activeFood] = await Promise.all([
    prisma.ajoPool.findFirst({ where: { groupId: group.id, status: 'ACTIVE' }, select: { id: true } }),
    prisma.foodPool.findFirst({ where: { groupId: group.id, status: { in: ['COLLECTING', 'LOCKED', 'DISPATCHED'] } }, select: { id: true } }),
  ]);
  if (activeAjo || activeFood) throw new HttpError(409, 'Finish active pools before archiving this group');
  await prisma.communityGroup.update({ where: { id: group.id }, data: { archivedAt: new Date() } });
  res.json({ ok: true, archived: true });
});

groupsRouter.delete('/:id/membership', async (req, res) => {
  const groupId = String(req.params.id);
  await assertGroupMember(groupId, req.user!.id);
  await assertCanLeaveGroup(groupId, req.user!.id);
  const group = await prisma.communityGroup.findUnique({ where: { id: groupId }, select: { adminId: true } });
  if (group?.adminId === req.user!.id) throw new HttpError(409, 'Transfer group ownership before leaving');
  await prisma.groupMember.delete({ where: { groupId_userId: { groupId, userId: req.user!.id } } });
  res.json({ ok: true });
});

groupsRouter.post('/:id/transfer-and-leave', async (req, res) => {
  const groupId = String(req.params.id);
  const { newAdminId } = z.object({ newAdminId: objectId }).parse(req.body);
  await assertGroupMember(groupId, req.user!.id);
  await assertCanLeaveGroup(groupId, req.user!.id);
  await prisma.$transaction(async (tx) => {
    const group = await tx.communityGroup.findUnique({ where: { id: groupId } });
    if (!group) throw new HttpError(404, 'Group not found');
    if (group.archivedAt) throw new HttpError(410, 'This group has been archived');
    if (group.adminId !== req.user!.id) throw new HttpError(403, 'Only the group admin can transfer ownership');
    const membership = await tx.groupMember.findUnique({ where: { groupId_userId: { groupId, userId: newAdminId } } });
    const successor = await tx.user.findUnique({ where: { id: newAdminId }, select: { role: true } });
    if (!membership || !successor || !['COLLECTOR', 'ADMIN'].includes(successor.role)) {
      throw new HttpError(400, 'Choose a group member with a Collector or Admin account');
    }
    await tx.communityGroup.update({ where: { id: groupId }, data: { adminId: newAdminId } });
    await tx.groupMember.delete({ where: { groupId_userId: { groupId, userId: req.user!.id } } });
  });
  res.json({ ok: true });
});

groupsRouter.post('/:id/report', async (req, res) => {
  const groupId = String(req.params.id);
  const { reason } = z.object({ reason: z.string().trim().min(8).max(1000) }).parse(req.body);
  await assertGroupMember(groupId, req.user!.id);
  const report = await prisma.groupReport.create({ data: { groupId, reporterId: req.user!.id, reason } });
  res.status(201).json({ reportId: report.id, status: report.status });
});

groupsRouter.get('/reports', roleGuard(['ADMIN']), async (_req, res) => {
  const reports = await prisma.groupReport.findMany({
    orderBy: { createdAt: 'desc' },
    include: { group: { select: { id: true, name: true } }, reporter: { select: { id: true, fullName: true } } },
  });
  res.json({ reports });
});

groupsRouter.get('/my-member-requests', async (req, res) => {
  const requests = await prisma.groupJoinRequest.findMany({
    where: { userId: req.user!.id, status: 'PENDING' },
    orderBy: { createdAt: 'desc' },
    include: {
      group: { select: { id: true, name: true, description: true, country: true, archivedAt: true } },
      requestedBy: { select: { id: true, fullName: true } },
    },
  });
  res.json({
    requests: requests.map(({ id, createdAt, group, requestedBy }) => ({
      id,
      createdAt,
      group: { id: group.id, name: group.name, description: group.description, country: group.country, archivedAt: group.archivedAt },
      requestedBy,
    })),
  });
});

groupsRouter.post('/member-requests/:id/respond', async (req, res) => {
  const requestId = objectId.parse(req.params.id);
  const { decision } = z.object({ decision: z.enum(['ACCEPT', 'DECLINE']) }).parse(req.body);
  const request = await prisma.groupJoinRequest.findUnique({
    where: { id: requestId },
    include: { group: { select: { id: true, archivedAt: true } } },
  });
  if (!request) throw new HttpError(404, 'Group request not found');
  if (request.userId !== req.user!.id) throw new HttpError(403, 'This request belongs to another member');
  if (request.status !== 'PENDING') throw new HttpError(409, 'This group request has already been answered');

  if (decision === 'ACCEPT') {
    await assertGroupActive(request.groupId);
    await assertPilotLimits({ groupId: request.groupId });
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.groupJoinRequest.updateMany({
      where: { id: request.id, userId: req.user!.id, status: 'PENDING' },
      data: { status: decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED', respondedAt: new Date() },
    });
    if (updated.count !== 1) throw new HttpError(409, 'This group request has already been answered');
    if (decision === 'ACCEPT') {
      await tx.groupMember.upsert({
        where: { groupId_userId: { groupId: request.groupId, userId: req.user!.id } },
        create: { groupId: request.groupId, userId: req.user!.id },
        update: {},
      });
    }
  });
  res.json({ success: true, decision });
});

groupsRouter.get('/:id/member-lookup', async (req, res) => {
  const groupId = objectId.parse(req.params.id);
  const { phoneNumber } = z.object({ phoneNumber: z.string().min(1) }).parse(req.query);
  const group = await assertGroupAdmin(groupId, req.user!.id);
  const phone = normalizePhone(phoneNumber, group.country);
  if (!phone) return res.json({ member: null, alreadyMember: false, requestStatus: null, reason: 'INVALID_PHONE' });

  const user = await prisma.user.findFirst({ where: { phoneNumber: phone }, select: { id: true, fullName: true } });
  if (!user) return res.json({ member: null, alreadyMember: false, requestStatus: null, reason: 'NOT_REGISTERED' });
  const [membership, request] = await Promise.all([
    prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId: user.id } } }),
    prisma.groupJoinRequest.findUnique({ where: { groupId_userId: { groupId, userId: user.id } }, select: { status: true } }),
  ]);
  res.json({ member: user, alreadyMember: !!membership, requestStatus: request?.status ?? null });
});

groupsRouter.post('/:id/member-requests', async (req, res) => {
  const groupId = objectId.parse(req.params.id);
  const { phoneNumber } = z.object({ phoneNumber: z.string().min(1) }).parse(req.body);
  const group = await assertGroupAdmin(groupId, req.user!.id);
  const result = await createGroupJoinRequest(groupId, req.user!.id, group.country, phoneNumber);
  if (result.kind === 'invalid') throw new HttpError(400, `Enter a valid ${COUNTRIES[group.country]?.name ?? ''} phone number`);
  if (result.kind === 'unregistered') throw new HttpError(404, 'This number is not registered. Ask them to create an ÀJỌ account first.');
  if (result.kind === 'member') throw new HttpError(409, 'This person is already a member of the group');
  res.status(result.kind === 'requested' ? 201 : 200).json({ requestId: result.requestId, fullName: result.fullName, alreadyPending: result.kind === 'pending' });
});

groupsRouter.post('/:id/invite', async (req, res) => {
  const groupId = String(req.params.id);
  const { phoneNumbers } = z.object({ phoneNumbers: z.array(z.string()).min(1).max(100) }).parse(req.body);
  const group = await assertGroupAdmin(groupId, req.user!.id);
  const result = { requested: 0, alreadyPending: 0, alreadyMembers: 0, unregistered: [] as string[], invalid: [] as string[] };
  for (const raw of phoneNumbers) {
    const outcome = await createGroupJoinRequest(groupId, req.user!.id, group.country, raw);
    if (outcome.kind === 'requested') result.requested++;
    else if (outcome.kind === 'pending') result.alreadyPending++;
    else if (outcome.kind === 'member') result.alreadyMembers++;
    else if (outcome.kind === 'unregistered') result.unregistered.push(raw);
    else result.invalid.push(raw);
  }
  res.json(result);
});

groupsRouter.get('/:id', async (req, res) => {
  const groupId = String(req.params.id);
  const membership = await assertGroupMember(groupId, req.user!.id);
  const group = await prisma.communityGroup.findUnique({
    where: { id: groupId },
    include: {
      members: { include: { user: { select: { id: true, fullName: true, memberStatus: true, accountType: true, role: true, collectorApproved: true } } } },
    },
  });
  if (!group) throw new HttpError(404, 'Group not found');
  const [messages, activeAjo, activeFood] = await Promise.all([
    prisma.groupMessage.findMany({
      where: { groupId, createdAt: { gte: membership.joinedAt } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { sender: { select: { id: true, fullName: true } } },
    }),
    prisma.ajoPool.findMany({ where: { groupId, status: 'ACTIVE' }, select: { id: true, title: true } }),
    prisma.foodPool.findMany({ where: { groupId, status: { in: ['COLLECTING', 'LOCKED', 'DISPATCHED'] } }, select: { id: true } }),
  ]);
  await markMessagesDelivered(groupId, req.user!.id, membership.joinedAt);
  res.json({
    group: {
      id: group.id,
      name: group.name,
      description: group.description,
      avatarUrl: group.avatarUrl,
      adminId: group.adminId,
      currency: group.currency,
      country: group.country,
      archivedAt: group.archivedAt,
    },
    members: await Promise.all(
      group.members.map(async (m) => ({ ...m.user, isAdmin: m.userId === group.adminId, trust: await getTrust(m.userId) })),
    ),
    collector: await getCollectorStats(group.adminId),
    isCollector: group.adminId === req.user!.id,
    messages: await hydrateMessages(messages, req.user!.id, group.members.map(({ userId, joinedAt }) => ({ userId, joinedAt })), membership.joinedAt),
    activePoolsCount: activeAjo.length + activeFood.length,
    ajoPools: activeAjo,
    foodPools: activeFood,
  });
});

groupsRouter.post('/:id/messages', async (req, res) => {
  const groupId = String(req.params.id);
  const membership = await assertGroupMember(groupId, req.user!.id);
  await assertGroupActive(groupId);
  const body = z
    .object({
      content: z.string().max(2000).optional(),
      audioUrl: z.string().url().optional(),
      messageType: z.enum(['TEXT', 'AUDIO']).default('TEXT'),
      replyToId: objectId.optional(),
      waveform: z.array(z.number().min(0).max(1)).max(120).optional(),
    })
    .refine((b) => b.content || b.audioUrl, 'content or audioUrl required')
    .parse(req.body);
  if (body.waveform?.length && body.messageType !== 'AUDIO') throw new HttpError(400, 'Waveforms are only valid for voice notes');
  if (body.replyToId) {
    const reply = await prisma.groupMessage.findFirst({
      where: { id: body.replyToId, groupId, createdAt: { gte: membership.joinedAt } },
    });
    if (!reply) throw new HttpError(404, 'Reply target not found');
  }
  const message = await prisma.groupMessage.create({
    data: { groupId, senderId: req.user!.id, ...body, waveform: body.waveform ?? [] },
    include: { sender: { select: { id: true, fullName: true } } },
  });
  const members = await prisma.groupMember.findMany({ where: { groupId }, select: { userId: true, joinedAt: true } });
  try {
    const [group, recipients] = await Promise.all([
      prisma.communityGroup.findUnique({ where: { id: groupId }, select: { name: true } }),
      prisma.groupMember.findMany({
        where: { groupId, userId: { not: req.user!.id }, joinedAt: { lte: message.createdAt } },
        include: { user: { select: { email: true } } },
      }),
    ]);
    const text = body.audioUrl
      ? `Voice message${body.content ? `: ${body.content}` : ''}\n${body.audioUrl}`
      : body.content ?? '';
    const subject = `New message in ${group?.name ?? 'your ÀJỌ group'}`;
    const senderName = message.sender?.fullName ?? 'ÀJỌ member';
    await Promise.all(recipients.map(({ user }) =>
      safeEmail(user.email, subject, `New message from ${senderName}:\n\n${text}\n\nOpen ÀJỌ to reply.`),
    ));
  } catch (error) {
    console.error('[groups] message email notification failed:', error instanceof Error ? error.message : error);
  }
  res.status(201).json({ message: (await hydrateMessages([message], req.user!.id, members, membership.joinedAt))[0] });
});

groupsRouter.delete('/:id/messages/:messageId', async (req, res) => {
  const groupId = String(req.params.id);
  const messageId = objectId.parse(String(req.params.messageId));
  const membership = await assertGroupMember(groupId, req.user!.id);
  await assertGroupActive(groupId);
  const message = await prisma.groupMessage.findFirst({
    where: { id: messageId, groupId, createdAt: { gte: membership.joinedAt } },
  });
  if (!message || message.senderId !== req.user!.id || message.deletedAt || !['TEXT', 'AUDIO'].includes(message.messageType)) {
    throw new HttpError(404, 'Message not found');
  }
  await prisma.groupMessage.update({
    where: { id: messageId },
    data: { content: null, audioUrl: null, waveform: [], pinnedAt: null, deletedAt: new Date() },
  });
  res.json({ ok: true });
});

groupsRouter.patch('/:id/messages/:messageId/pin', async (req, res) => {
  const groupId = String(req.params.id);
  const messageId = objectId.parse(String(req.params.messageId));
  const { pinned } = z.object({ pinned: z.boolean() }).parse(req.body);
  const membership = await assertGroupMember(groupId, req.user!.id);
  await assertGroupActive(groupId);
  const message = await prisma.groupMessage.findFirst({
    where: { id: messageId, groupId, createdAt: { gte: membership.joinedAt } },
  });
  if (!message || message.deletedAt || message.messageType === 'SYSTEM') throw new HttpError(404, 'Message not found');
  await prisma.groupMessage.update({
    where: { id: messageId },
    data: { pinnedAt: pinned ? message.pinnedAt ?? new Date() : null },
  });
  res.json({ ok: true, pinned });
});

groupsRouter.get('/:id/messages', async (req, res) => {
  const groupId = String(req.params.id);
  const membership = await assertGroupMember(groupId, req.user!.id);
  const { before, limit } = z
    .object({ before: objectId.optional(), limit: z.coerce.number().int().min(1).max(100).default(50) })
    .parse(req.query);
  const messages = await prisma.groupMessage.findMany({
    where: { groupId, createdAt: { gte: membership.joinedAt } },
    orderBy: { createdAt: 'desc' },
    take: limit,
    ...(before ? { cursor: { id: before }, skip: 1 } : {}),
    include: { sender: { select: { id: true, fullName: true } } },
  });
  await markMessagesDelivered(groupId, req.user!.id, membership.joinedAt);
  const members = await prisma.groupMember.findMany({ where: { groupId }, select: { userId: true, joinedAt: true } });
  res.json({ messages: await hydrateMessages(messages, req.user!.id, members, membership.joinedAt) });
});

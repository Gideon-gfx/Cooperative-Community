import { Router } from 'express';
import { FinancialAssistanceRequestStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { HttpError } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { objectId } from '../../lib/validators';
import { authenticate, roleGuard } from '../../middleware/auth.middleware';

export const financialAssistanceRouter = Router();
financialAssistanceRouter.use(authenticate);

const profileInput = z.object({
  services: z.string().trim().min(20).max(2000),
  feeNaira: z.number().finite().min(0).max(1_000_000),
  feeDetails: z.string().trim().max(500).optional(),
});

financialAssistanceRouter.get('/me', async (req, res) => {
  const profile = await prisma.financialAssistantProfile.findUnique({ where: { userId: req.user!.id } });
  res.json({ profile });
});

financialAssistanceRouter.post('/application', async (req, res) => {
  const body = profileInput.parse(req.body);
  const previous = await prisma.financialAssistantProfile.findUnique({ where: { userId: req.user!.id } });
  if (previous?.status === 'APPROVED') throw new HttpError(409, 'Your financial assistant profile is already approved. Update your rates instead.');
  if (previous?.status === 'PENDING') throw new HttpError(409, 'Your application is already waiting for review.');
  const profile = await prisma.financialAssistantProfile.upsert({
    where: { userId: req.user!.id },
    create: { userId: req.user!.id, ...body, status: 'PENDING', reviewedById: null, reviewNote: null },
    update: { ...body, status: 'PENDING', reviewedById: null, reviewNote: null },
  });
  await audit(req.user!.id, 'FINANCIAL_ASSISTANT_APPLIED', 'FinancialAssistantProfile', profile.id);
  res.status(201).json({ profile });
});

financialAssistanceRouter.patch('/me/rates', async (req, res) => {
  const body = z.object({
    feeNaira: z.number().finite().min(0).max(1_000_000),
    feeDetails: z.string().trim().max(500).optional(),
  }).parse(req.body);
  const profile = await prisma.financialAssistantProfile.findUnique({ where: { userId: req.user!.id } });
  if (!profile || profile.status !== 'APPROVED') throw new HttpError(403, 'Only approved financial assistants can update rates');
  const updated = await prisma.financialAssistantProfile.update({ where: { id: profile.id }, data: body });
  await audit(req.user!.id, 'FINANCIAL_ASSISTANT_RATES_UPDATED', 'FinancialAssistantProfile', profile.id, { feeNaira: body.feeNaira });
  res.json({ profile: updated });
});

financialAssistanceRouter.get('/directory', async (_req, res) => {
  const profiles = await prisma.financialAssistantProfile.findMany({
    where: { status: 'APPROVED' },
    orderBy: [{ updatedAt: 'desc' }],
  });
  const users = await prisma.user.findMany({
    where: { id: { in: profiles.map((profile) => profile.userId) } },
    select: { id: true, fullName: true },
  });
  const names = new Map(users.map((user) => [user.id, user.fullName]));
  res.json({
    assistants: profiles.map(({ id, userId, services, feeNaira, feeDetails }) => ({
      id, userId, fullName: names.get(userId) ?? 'Financial assistant', services, feeNaira, feeDetails,
    })),
  });
});

financialAssistanceRouter.post('/requests', async (req, res) => {
  const body = z.object({ assistantProfileId: objectId, message: z.string().trim().min(10).max(1000) }).parse(req.body);
  const profile = await prisma.financialAssistantProfile.findUnique({ where: { id: body.assistantProfileId } });
  if (!profile || profile.status !== 'APPROVED') throw new HttpError(404, 'Financial assistant not found');
  if (profile.userId === req.user!.id) throw new HttpError(400, 'You cannot request assistance from yourself');
  const request = await prisma.financialAssistanceRequest.create({
    data: { assistantProfileId: profile.id, requesterId: req.user!.id, message: body.message },
  });
  await audit(req.user!.id, 'FINANCIAL_ASSISTANCE_REQUESTED', 'FinancialAssistanceRequest', request.id, { assistantUserId: profile.userId });
  res.status(201).json({ request });
});

financialAssistanceRouter.get('/requests', async (req, res) => {
  const profile = await prisma.financialAssistantProfile.findUnique({ where: { userId: req.user!.id } });
  const requests = await prisma.financialAssistanceRequest.findMany({
    where: { OR: [{ requesterId: req.user!.id }, ...(profile ? [{ assistantProfileId: profile.id }] : [])] },
    orderBy: { createdAt: 'desc' },
  });
  const assistantProfiles = await prisma.financialAssistantProfile.findMany({
    where: { id: { in: requests.map((request) => request.assistantProfileId) } },
    select: { id: true, userId: true },
  });
  const assistantUsers = new Map(assistantProfiles.map((assistant) => [assistant.id, assistant.userId]));
  const otherUserIds = [...new Set(requests.map((request) => (
    request.requesterId === req.user!.id ? assistantUsers.get(request.assistantProfileId) ?? '' : request.requesterId
  )).filter(Boolean))];
  const otherUsers = await prisma.user.findMany({
    where: { id: { in: otherUserIds } },
    select: { id: true, fullName: true, email: true, phoneNumber: true },
  });
  const names = new Map(otherUsers.map((user) => [user.id, user.fullName]));
  const people = new Map(otherUsers.map((user) => [user.id, user]));
  const assistantContacts = new Map(assistantProfiles.map((assistant) => {
    const person = people.get(assistant.userId);
    return [assistant.id, person ? { email: person.email, phoneNumber: person.phoneNumber } : null] as const;
  }));
  res.json({
    requests: requests.map((request) => ({
      ...request,
      otherPartyName: request.requesterId === req.user!.id
        ? names.get(assistantUsers.get(request.assistantProfileId) ?? '') ?? null
        : names.get(request.requesterId) ?? null,
      ...(request.requesterId === req.user!.id && ['ACCEPTED', 'COMPLETED'].includes(request.status)
        ? { assistantContact: assistantContacts.get(request.assistantProfileId) ?? null }
        : {}),
    })),
  });
});

financialAssistanceRouter.patch('/requests/:id/status', async (req, res) => {
  const body = z.object({
    status: z.nativeEnum(FinancialAssistanceRequestStatus),
    responseNote: z.string().trim().max(500).optional(),
  }).parse(req.body);
  const request = await prisma.financialAssistanceRequest.findUnique({
    where: { id: String(req.params.id) },
    include: { assistant: { select: { userId: true } } },
  });
  if (!request) throw new HttpError(404, 'Assistance request not found');
  const isAssistant = request.assistant.userId === req.user!.id;
  const allowed = isAssistant
    ? (request.status === 'REQUESTED' && ['ACCEPTED', 'DECLINED'].includes(body.status)) ||
      (request.status === 'ACCEPTED' && body.status === 'COMPLETED')
    : request.requesterId === req.user!.id && request.status === 'REQUESTED' && body.status === 'CANCELLED';
  if (!allowed) throw new HttpError(403, 'You cannot make that change to this request');
  const updated = await prisma.financialAssistanceRequest.update({
    where: { id: request.id },
    data: { status: body.status, ...(isAssistant ? { responseNote: body.responseNote } : {}) },
  });
  await audit(req.user!.id, 'FINANCIAL_ASSISTANCE_REQUEST_UPDATED', 'FinancialAssistanceRequest', request.id, { status: body.status });
  res.json({ request: updated });
});

financialAssistanceRouter.get('/admin/applications', roleGuard(['ADMIN']), async (_req, res) => {
  const applications = await prisma.financialAssistantProfile.findMany({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: applications.map((application) => application.userId) } },
    select: { id: true, fullName: true, email: true, phoneNumber: true },
  });
  const people = new Map(users.map((user) => [user.id, user]));
  res.json({ applications: applications.map((application) => ({ ...application, applicant: people.get(application.userId) ?? null })) });
});

financialAssistanceRouter.patch('/admin/applications/:id/review', roleGuard(['ADMIN']), async (req, res) => {
  const body = z.object({
    status: z.enum(['APPROVED', 'REJECTED']),
    reviewNote: z.string().trim().max(500).optional(),
  }).parse(req.body);
  const application = await prisma.financialAssistantProfile.findUnique({ where: { id: String(req.params.id) } });
  if (!application || application.status !== 'PENDING') throw new HttpError(404, 'Pending application not found');
  const updated = await prisma.financialAssistantProfile.update({
    where: { id: application.id },
    data: { status: body.status, reviewedById: req.user!.id, reviewNote: body.reviewNote },
  });
  await audit(req.user!.id, 'FINANCIAL_ASSISTANT_APPLICATION_REVIEWED', 'FinancialAssistantProfile', application.id, { status: body.status });
  res.json({ profile: updated });
});

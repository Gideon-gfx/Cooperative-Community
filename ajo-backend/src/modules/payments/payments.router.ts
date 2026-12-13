import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { HttpError } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { objectId } from '../../lib/validators';
import { authenticate, roleGuard } from '../../middleware/auth.middleware';
import { disbursementStatus, verifyWebhookSignature } from '../../services/paystack.service';
import { serializeEntry } from '../ledger/ledger.router';
import { recordBillingPayment } from '../billing/billing.service';
import { PaystackEscrowProvider } from './paystack-escrow.provider';
import { approveTier, cleanRecord, completedCycles, eligibleTier, requestFundsMode, requestTierUpgrade, requestCollectorIdentityReview, reviewCollectorIdentity } from './custody.service';
import { contribute, previewFees } from './payments.service';
import { recordPaystackAjoPayment } from '../ajo/ajo.service';

export const paymentsRouter = Router();

async function processCharge(reference: string) {
  if (reference.startsWith('AJO-')) return recordPaystackAjoPayment(reference);
  const escrow = new PaystackEscrowProvider();
  return /^CC[SC]-/.test(reference)
    ? recordBillingPayment(reference, reference)
    : escrow.recordCollected(reference, reference);
}

// Paystack redirects the browser here after checkout. The result is not trusted: the billing/escrow handler
// independently verifies the reference, amount, currency and status against Paystack's API.
paymentsRouter.get('/callback/paystack', async (req, res) => {
  const parsed = z.object({ reference: z.string().min(1).max(100) }).safeParse(req.query);
  if (!parsed.success) return void res.status(400).json({ error: 'Missing payment reference' });
  const outcome = await processCharge(parsed.data.reference);
  if (outcome === 'NOT_PAID') return void res.status(409).json({ ok: false, outcome });
  if (outcome === 'AMOUNT_MISMATCH') return void res.status(422).json({ ok: false, outcome });
  if (outcome === 'UNKNOWN') return void res.status(404).json({ ok: false, outcome });
  res.json({ ok: true, outcome });
});

// ── Paystack webhook ────────────────────────────────────────────────────────
// Unauthenticated by design: the HMAC-SHA512 signature over the RAW body is the authentication. Each delivery is
// recorded once (WebhookReceipt), so Paystack's retries and duplicates are harmless.
paymentsRouter.post('/webhook/paystack', async (req, res) => {
  const raw = (req as unknown as { rawBody?: Buffer }).rawBody;
  if (!raw || !verifyWebhookSignature(raw, req.header('x-paystack-signature'))) {
    console.warn('[webhook] rejected: bad or missing Paystack signature');
    return void res.status(401).json({ error: 'Invalid signature' });
  }
  const body = z
    .object({ event: z.string(), data: z.object({ reference: z.string().optional() }).passthrough() })
    .safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'Malformed event' });
  const { event, data } = body.data;
  const ref = data.reference;
  if (!ref) return void res.status(400).json({ error: 'No reference' });

  const key = `${event}:${ref}`;
  try {
    await prisma.webhookReceipt.create({ data: { transactionReference: key, eventType: event } });
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') return void res.json({ ok: true, duplicate: true });
    throw e;
  }

  try {
    let outcome: string = 'IGNORED';
    if (event === 'charge.success') {
      outcome = await processCharge(ref);
      if (outcome === 'NOT_PAID') {
        await prisma.webhookReceipt.deleteMany({ where: { transactionReference: key } });
        return void res.status(503).json({ error: 'Payment is not yet verifiable; retry the webhook' });
      }
    } else if (['transfer.success', 'transfer.failed', 'transfer.reversed'].includes(event)) {
      const state = await disbursementStatus(ref);
      if (state === 'PENDING') {
        await prisma.webhookReceipt.deleteMany({ where: { transactionReference: key } });
        return void res.status(503).json({ error: 'Transfer is not yet verifiable; retry the webhook' });
      }
      outcome = await new PaystackEscrowProvider().finalizeDisbursement(ref, state === 'SUCCESS', state === 'FAILED' ? event : undefined);
    }
    res.json({ ok: true, outcome });
  } catch (e) {
    // Let Paystack retry: forget that we saw this delivery, then fail.
    await prisma.webhookReceipt.deleteMany({ where: { transactionReference: key } });
    console.error('[webhook] handler failed', (e as Error).message);
    res.status(500).json({ error: 'Could not process the event' });
  }
});

// ── Authenticated routes ────────────────────────────────────────────────────
paymentsRouter.use(authenticate);

const purposeType = z.enum(['AJO', 'CCGB', 'SETTLEMENT_FUND']);
const amount = z.union([z.string().min(1).max(20), z.number()]);

/** Pay into a group. Escrow returns a checkout link; custody records the declared payment. The user always comes from the token. */
paymentsRouter.post('/contribute', async (req, res) => {
  const b = z
    .object({ groupId: objectId, purposeType, purposeId: objectId, amount, facilitatorAccountId: objectId.optional(), bankReference: z.string().trim().max(100).optional(), proofImageUrl: z.string().url().optional() })
    .parse(req.body);
  const out = await contribute(req.user!, b);
  res.status(201).json({ ...out, result: out.result.kind === 'DECLARED' ? { kind: 'DECLARED', entry: serializeEntry(out.result.entry) } : out.result });
});

/** Ask to change a group's funds mode. It only takes effect at the start of the next cycle. */
paymentsRouter.post('/groups/:groupId/funds-mode', async (req, res) => {
  const { mode } = z.object({ mode: z.enum(['ESCROW', 'COLLECTOR_CUSTODY']) }).parse(req.body);
  const g = await requestFundsMode(req.user!, String(req.params.groupId), mode);
  res.json({ fundsMode: g.fundsMode, pendingFundsMode: g.pendingFundsMode, effective: 'at the start of the next cycle' });
});

paymentsRouter.patch('/groups/:groupId/registration', roleGuard(['ADMIN']), async (req, res) => {
  const { status } = z.object({ status: z.enum(['UNREGISTERED', 'IN_PROGRESS', 'REGISTERED']) }).parse(req.body);
  const g = await prisma.communityGroup.update({ where: { id: String(req.params.groupId) }, data: { registrationStatus: status } });
  await audit(req.user!.id, 'GROUP_REGISTRATION_SET', 'CommunityGroup', g.id, { status });
  res.json({ registrationStatus: g.registrationStatus });
});

// ── Collector verification & custody tiers ──
paymentsRouter.get('/custody/me', async (req, res) => {
  const kyc = await prisma.collectorKyc.findUnique({ where: { userId: req.user!.id } });
  const [{ clean, ...rates }, cycles] = await Promise.all([cleanRecord(req.user!.id), completedCycles(req.user!.id)]);
  res.json({
    approvedTier: kyc?.bvnVerified && kyc.bvnNameMatch ? kyc.approvedTier : 0,
    requestedTier: kyc?.requestedTier ?? null,
    pendingTier: kyc?.pendingTier ?? null,
    eligibleTier: eligibleTier(kyc, cycles, clean),
    cleanRecord: { clean, ...rates },
    completedCycles: cycles,
    bvnVerified: kyc?.bvnVerified ?? false,
    ninVerified: kyc?.ninVerified ?? false,
    bvnNameMatch: kyc?.bvnNameMatch ?? false,
    ninNameMatch: kyc?.ninNameMatch ?? false,
    identityReviewStatus: kyc?.identityReviewStatus ?? null,
    identityReviewKind: kyc?.identityReviewKind ?? null,
    identityReviewNote: kyc?.identityReviewNote ?? null,
  });
});

/** Submit a request for an administrator to review identity evidence outside the app. No ID number is accepted. */
paymentsRouter.post('/custody/identity-review', async (req, res) => {
  const { kind } = z.object({ kind: z.enum(['BVN', 'NIN']) }).parse(req.body);
  const review = await requestCollectorIdentityReview(req.user!.id, req.user!.role, kind);
  res.status(202).json({ identityReviewStatus: review.identityReviewStatus, identityReviewKind: review.identityReviewKind });
});

paymentsRouter.get('/custody/admin/identity-reviews', roleGuard(['ADMIN']), async (_req, res) => {
  const reviews = await prisma.collectorKyc.findMany({
    where: { identityReviewStatus: 'PENDING' },
    orderBy: { identityRequestedAt: 'asc' },
    take: 100,
    select: { userId: true, identityReviewKind: true, identityRequestedAt: true },
  });
  const userIds = reviews.map((review) => review.userId);
  const [users, groups] = userIds.length
    ? await Promise.all([
        prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true, email: true, phoneNumber: true } }),
        prisma.communityGroup.findMany({ where: { adminId: { in: userIds } }, select: { adminId: true, name: true } }),
      ])
    : [[], []];
  const userById = new Map(users.map((user) => [user.id, user]));
  const groupsByUser = new Map<string, string[]>();
  for (const group of groups) groupsByUser.set(group.adminId, [...(groupsByUser.get(group.adminId) ?? []), group.name]);
  res.json({
    reviews: reviews.flatMap((review) => {
      const user = userById.get(review.userId);
      return user ? [{ ...review, fullName: user.fullName, email: user.email, phoneNumber: user.phoneNumber, groups: groupsByUser.get(user.id) ?? [] }] : [];
    }),
  });
});

paymentsRouter.patch('/custody/admin/identity-reviews/:userId', roleGuard(['ADMIN']), async (req, res) => {
  const userId = objectId.parse(String(req.params.userId));
  const body = z.object({ status: z.enum(['APPROVED', 'REJECTED']), note: z.string().trim().max(300).optional() }).parse(req.body);
  res.json(await reviewCollectorIdentity(req.user!.id, userId, body.status, body.note));
});

paymentsRouter.post('/custody/tier/request', async (req, res) => {
  const { tier } = z.object({ tier: z.number().int().min(1).max(3) }).parse(req.body);
  res.json({ requestedTier: (await requestTierUpgrade(req.user!.id, tier)).requestedTier });
});

paymentsRouter.patch('/custody/tier/:userId/approve', roleGuard(['ADMIN']), async (req, res) => {
  const { tier } = z.object({ tier: z.number().int().min(1).max(3) }).parse(req.body);
  res.json({ approvedTier: (await approveTier(req.user!.id, String(req.params.userId), tier)).approvedTier });
});

/** The Trust Board endorses a collector for tier 2+. */
paymentsRouter.patch('/custody/endorse/:userId', roleGuard(['BOARD_MEMBER', 'ADMIN']), async (req, res) => {
  const kyc = await prisma.collectorKyc.update({ where: { userId: String(req.params.userId) }, data: { boardEndorsed: true } }).catch(() => {
    throw new HttpError(404, 'This collector has not started verification');
  });
  await audit(req.user!.id, 'CUSTODY_ENDORSED', 'CollectorKyc', kyc.id, { userId: kyc.userId });
  res.json({ boardEndorsed: true });
});

/** An admin records the document checks done outside the app (address, certificate, licences, entity account name). */
paymentsRouter.patch('/custody/attest/:userId', roleGuard(['ADMIN']), async (req, res) => {
  const b = z.object({ addressAttested: z.boolean().optional(), entityCertVerified: z.boolean().optional(), licenseDocsVerified: z.boolean().optional(), entityAccountName: z.string().trim().min(2).max(120).optional() }).parse(req.body);
  const kyc = await prisma.collectorKyc.update({ where: { userId: String(req.params.userId) }, data: b }).catch(() => {
    throw new HttpError(404, 'This collector has not started verification');
  });
  await audit(req.user!.id, 'CUSTODY_DOCS_ATTESTED', 'CollectorKyc', kyc.id, { userId: kyc.userId, fields: Object.keys(b) });
  res.json({ ok: true });
});

export const feesRouter = Router();
feesRouter.use(authenticate);
feesRouter.get('/preview', async (req, res) => {
  const q = z.object({ amount: amount, purpose: purposeType, collectorFeePct: z.coerce.number().min(0).max(100).optional(), transportFee: amount.optional() }).parse(req.query);
  const p = await previewFees({ amount: q.amount, purposeType: q.purpose, collectorFeePct: q.collectorFeePct, transportFee: q.transportFee });
  res.json({ waterfall: p.waterfall, platformCommissionBp: p.platformCommissionBp, gatewayFeeBearer: p.gatewayFeeBearer });
});

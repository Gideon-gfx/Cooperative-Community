process.env.PAYSTACK_SECRET_KEY = 'test-secret';

const mockPrisma: Record<string, any> = {
  webhookReceipt: { create: jest.fn(), deleteMany: jest.fn() },
  auditLog: { create: jest.fn() },
};
const recordCollected = jest.fn();
const finalizeDisbursement = jest.fn();
const disbursementStatus = jest.fn();
const mockRecordPaystackAjoPayment = jest.fn();
jest.mock('../lib/prisma', () => ({ prisma: mockPrisma }));
jest.mock('../lib/notify', () => ({ safeSms: jest.fn(), safeSmsAndEmail: jest.fn(), naira: (n: unknown) => `₦${n}` }));
jest.mock('../services/paystack.service', () => ({
  ...jest.requireActual('../services/paystack.service'),
  disbursementStatus: (...args: unknown[]) => disbursementStatus(...args),
}));
jest.mock('../modules/payments/paystack-escrow.provider', () => ({
  PaystackEscrowProvider: jest.fn().mockImplementation(() => ({ recordCollected, finalizeDisbursement })),
}));
jest.mock('../modules/ajo/ajo.service', () => ({
  recordPaystackAjoPayment: (...args: unknown[]) => mockRecordPaystackAjoPayment(...args),
}));

import crypto from 'crypto';
import express from 'express';
import type { AddressInfo } from 'net';
import { paymentsRouter } from '../modules/payments/payments.router';
import { errorHandler } from '../middleware/error.middleware';

const app = express();
app.use(express.json({ verify: (req, _res, buf) => { (req as unknown as { rawBody: Buffer }).rawBody = buf; } }));
app.use('/api/payments', paymentsRouter);
app.use(errorHandler);

const server = app.listen(0);
const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/payments`;
const webhookUrl = `${baseUrl}/webhook/paystack`;
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const sign = (raw: string, secret = 'test-secret') => crypto.createHmac('sha512', secret).update(raw).digest('hex');
const post = (payload: unknown, sig?: string | null) => {
  const raw = JSON.stringify(payload);
  return fetch(webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json', ...(sig === null ? {} : { 'x-paystack-signature': sig ?? sign(raw) }) }, body: raw });
};
const paid = { event: 'charge.success', data: { reference: 'CCA-1' } };

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.webhookReceipt.create.mockResolvedValue({});
  recordCollected.mockResolvedValue('RECORDED');
  finalizeDisbursement.mockResolvedValue('DONE');
  disbursementStatus.mockResolvedValue('SUCCESS');
  mockRecordPaystackAjoPayment.mockResolvedValue('RECORDED');
});

describe('POST /api/payments/webhook/paystack', () => {
  it('rejects a missing, wrong or tampered signature before doing anything', async () => {
    expect((await post(paid, null)).status).toBe(401);
    expect((await post(paid, sign(JSON.stringify(paid), 'wrong'))).status).toBe(401);
    const tampered = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-paystack-signature': sign(JSON.stringify(paid)) },
      body: JSON.stringify({ ...paid, data: { reference: 'CCA-2' } }),
    });
    expect(tampered.status).toBe(401);
    expect(mockPrisma.webhookReceipt.create).not.toHaveBeenCalled();
    expect(recordCollected).not.toHaveBeenCalled();
  });

  it('records a paid transaction exactly once using Paystack reference', async () => {
    const r = await post(paid);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, outcome: 'RECORDED' });
    expect(recordCollected).toHaveBeenCalledWith('CCA-1', 'CCA-1');
    expect(mockPrisma.webhookReceipt.create).toHaveBeenCalledWith({ data: { transactionReference: 'charge.success:CCA-1', eventType: 'charge.success' } });
  });

  it('a redelivered event is acknowledged and ignored', async () => {
    mockPrisma.webhookReceipt.create.mockRejectedValue({ code: 'P2002' });
    const r = await post(paid);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ duplicate: true });
    expect(recordCollected).not.toHaveBeenCalled();
  });

  it('forgets a receipt if processing fails so Paystack can retry', async () => {
    recordCollected.mockRejectedValue(new Error('db down'));
    const r = await post(paid);
    expect(r.status).toBe(500);
    expect(mockPrisma.webhookReceipt.deleteMany).toHaveBeenCalledWith({ where: { transactionReference: 'charge.success:CCA-1' } });
  });

  it('does not acknowledge an unverified payment as complete', async () => {
    recordCollected.mockResolvedValue('NOT_PAID');
    expect((await post(paid)).status).toBe(503);
    expect(mockPrisma.webhookReceipt.deleteMany).toHaveBeenCalledWith({ where: { transactionReference: 'charge.success:CCA-1' } });
  });

  it('checks transfers with Paystack before finalizing payouts', async () => {
    await post({ event: 'transfer.success', data: { reference: 'CCR-1' } });
    expect(disbursementStatus).toHaveBeenCalledWith('CCR-1');
    expect(finalizeDisbursement).toHaveBeenCalledWith('CCR-1', true, undefined);
    disbursementStatus.mockResolvedValue('FAILED');
    await post({ event: 'transfer.failed', data: { reference: 'CCR-2' } });
    expect(finalizeDisbursement).toHaveBeenCalledWith('CCR-2', false, 'transfer.failed');
  });

  it('ignores unknown events and rejects malformed bodies', async () => {
    const r = await post({ event: 'something.new', data: { reference: 'X' } });
    expect(await r.json()).toMatchObject({ outcome: 'IGNORED' });
    expect((await post({ nope: true })).status).toBe(400);
  });

  it('uses the callback as an independently verified, idempotent confirmation path', async () => {
    const r = await fetch(`${baseUrl}/callback/paystack?reference=CCA-1`);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, outcome: 'RECORDED' });
    expect(recordCollected).toHaveBeenCalledWith('CCA-1', 'CCA-1');
  });

  it('routes Ajo savings checkout callbacks and webhooks to the contribution verifier', async () => {
    const callback = await fetch(`${baseUrl}/callback/paystack?reference=AJO-SAVINGS-1`);
    expect(callback.status).toBe(200);
    expect(mockRecordPaystackAjoPayment).toHaveBeenCalledWith('AJO-SAVINGS-1');

    await post({ event: 'charge.success', data: { reference: 'AJO-SAVINGS-2' } });
    expect(mockRecordPaystackAjoPayment).toHaveBeenCalledWith('AJO-SAVINGS-2');
  });
});

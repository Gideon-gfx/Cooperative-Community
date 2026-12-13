import axios from 'axios';
import crypto from 'crypto';
import { config } from '../lib/config';

const { baseUrl } = config.paystack;
const authHeaders = () => ({ Authorization: `Bearer ${config.paystack.secretKey}` });

function assertConfigured() {
  if (!config.paystack.secretKey) throw new Error('PAYSTACK_SECRET_KEY is not configured');
}

export async function initializeTransaction(
  amountKobo: bigint,
  customerName: string,
  customerEmail: string,
  reference: string,
  metadata: Record<string, unknown> = {},
): Promise<{ checkoutUrl: string; transactionReference: string }> {
  assertConfigured();
  const amount = Number(amountKobo);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Payment amount is outside Paystack’s supported range');
  const { data } = await axios.post(
    `${baseUrl}/transaction/initialize`,
    {
      amount,
      email: customerEmail,
      reference,
      currency: 'NGN',
      callback_url: config.paystack.callbackUrl || undefined,
      metadata: { ...metadata, customer_name: customerName },
    },
    { headers: authHeaders() },
  );
  if (data.status !== true || !data.data?.authorization_url || data.data.reference !== reference) {
    throw new Error('Paystack returned an invalid transaction initialization response');
  }
  return { checkoutUrl: data.data.authorization_url, transactionReference: data.data.reference };
}

export interface VerifiedTransaction {
  status: string;
  reference: string;
  amount: number;
  currency: string;
  paid_at?: string | null;
  [key: string]: unknown;
}

export async function verifyTransaction(reference: string): Promise<VerifiedTransaction> {
  assertConfigured();
  const { data } = await axios.get(`${baseUrl}/transaction/verify/${encodeURIComponent(reference)}`, { headers: authHeaders() });
  if (data.status !== true || !data.data) throw new Error('Paystack could not verify the transaction');
  return data.data as VerifiedTransaction;
}

/** Paystack signs webhooks with HMAC-SHA512 (hex) of the exact raw body and the secret key. */
export function verifyWebhookSignature(rawBody: Buffer | string, signature: string | undefined, secret = config.paystack.secretKey): boolean {
  if (!signature || !secret) return false;
  const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  const provided = signature.trim().toLowerCase();
  if (!/^[a-f0-9]{128}$/.test(provided)) return false;
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(provided, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export interface PayoutItem {
  accountNumber: string;
  bankCode: string;
  amount: number;
  narration: string;
}

export interface SingleTransfer {
  amountNaira: string;
  reference: string;
  narration: string;
  bankCode: string;
  accountNumber: string;
  accountName?: string;
}

export type TransferState = 'SUCCESS' | 'PENDING' | 'FAILED';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const retryable = (error: unknown) => axios.isAxiosError(error) && (!error.response || error.response.status >= 500);

async function createTransferRecipient(t: Pick<SingleTransfer, 'accountNumber' | 'bankCode' | 'accountName'>): Promise<string> {
  const accountName = t.accountName ?? (await validateBankAccount(t.accountNumber, t.bankCode)).accountName;
  const { data } = await axios.post(
    `${baseUrl}/transferrecipient`,
    { type: 'nuban', name: accountName, account_number: t.accountNumber, bank_code: t.bankCode, currency: 'NGN' },
    { headers: authHeaders() },
  );
  const code = data.status === true ? data.data?.recipient_code : undefined;
  if (!code) throw new Error('Paystack did not return a transfer recipient');
  return code;
}

/** A Paystack transfer debits the merchant's available Paystack balance; it is not an escrow release. */
export async function initiateSingleTransfer(
  t: SingleTransfer,
  attempts = 3,
  backoffMs = 1000,
): Promise<{ state: TransferState; providerRef?: string; message?: string }> {
  assertConfigured();
  let last: unknown;
  for (let n = 0; n < attempts; n++) {
    let transferRequested = false;
    try {
      const amountKobo = Math.round(Number(t.amountNaira) * 100);
      if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) throw new Error('Transfer amount must be a positive number of kobo');
      const recipient = await createTransferRecipient(t);
      transferRequested = true;
      const { data } = await axios.post(
        `${baseUrl}/transfer`,
        { source: 'balance', amount: amountKobo, recipient, reason: t.narration, reference: t.reference, currency: 'NGN' },
        { headers: authHeaders() },
      );
      if (data.status !== true) throw new Error(data.message ?? 'Paystack rejected the transfer');
      const status = String(data.data?.status ?? '').toLowerCase();
      return {
        state: status === 'success' ? 'SUCCESS' : status === 'failed' || status === 'reversed' ? 'FAILED' : 'PENDING',
        providerRef: data.data?.reference ?? t.reference,
        message: data.message ?? (status === 'otp' ? 'Paystack requires transfer OTP authorization' : undefined),
      };
    } catch (error) {
      last = error;
      if (transferRequested) {
        try {
          const state = await disbursementStatus(t.reference);
          return { state, providerRef: t.reference, message: state === 'PENDING' ? 'Transfer is pending Paystack confirmation' : undefined };
        } catch (verifyError) {
          // A timeout/5xx after submitting may have reached Paystack. Never submit that reference again blindly.
          const ambiguous = retryable(error) || retryable(verifyError) || !axios.isAxiosError(verifyError);
          if (ambiguous) return { state: 'PENDING', providerRef: t.reference, message: 'Transfer submission is ambiguous; reconciliation will verify it' };
        }
      }
      if (!retryable(error)) break;
      if (n < attempts - 1) await sleep(backoffMs * 2 ** n);
    }
  }
  const message = axios.isAxiosError(last) ? (last.response?.data?.message ?? last.message) : String(last);
  return { state: axios.isAxiosError(last) && last.response && last.response.status < 500 ? 'FAILED' : 'PENDING', message };
}

export async function disbursementStatus(reference: string): Promise<TransferState> {
  assertConfigured();
  const { data } = await axios.get(`${baseUrl}/transfer/verify/${encodeURIComponent(reference)}`, { headers: authHeaders() });
  if (data.status !== true || !data.data?.status) throw new Error(data.message ?? 'Paystack could not verify the transfer');
  const status = String(data.data.status).toLowerCase();
  return status === 'success' ? 'SUCCESS' : status === 'failed' || status === 'reversed' ? 'FAILED' : 'PENDING';
}

/**
 * Paystack has no batch-transfer API. This compatibility helper submits individually referenced transfers in order;
 * a later failure can occur after earlier transfers have completed and is deliberately surfaced to the caller.
 */
export async function initiateSplitPayout(payouts: PayoutItem[]): Promise<string> {
  if (payouts.length === 0) throw new Error('No payouts supplied');
  const batchReference = `AJO-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  for (const [index, payout] of payouts.entries()) {
    const result = await initiateSingleTransfer({
      amountNaira: String(payout.amount),
      reference: `${batchReference}-${index}`,
      narration: payout.narration,
      bankCode: payout.bankCode,
      accountNumber: payout.accountNumber,
    });
    if (result.state !== 'SUCCESS') throw new Error(`Paystack payout ${index + 1} ${result.state.toLowerCase()}: ${result.message ?? 'check transfer status'}`);
  }
  return batchReference;
}

/** Asks the bank who owns the account number using Paystack's account resolution API. */
export async function validateBankAccount(accountNumber: string, bankCode: string): Promise<{ accountName: string }> {
  assertConfigured();
  const { data } = await axios.get(`${baseUrl}/bank/resolve`, { params: { account_number: accountNumber, bank_code: bankCode }, headers: authHeaders() });
  const name = data.status === true ? String(data.data?.account_name ?? '').trim() : '';
  if (!name) throw new Error(data.message ?? 'The bank did not return an account name');
  return { accountName: name };
}

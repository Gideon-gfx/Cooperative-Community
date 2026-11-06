import 'dotenv/config';

const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' ? Number(v) : d);

export const config = {
  port: num(process.env.PORT, 4000),
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  // Paystack collects and transfers from the merchant balance; its balance is not a segregated escrow account.
  paystack: {
    secretKey: process.env.PAYSTACK_SECRET_KEY || '',
    baseUrl: (process.env.PAYSTACK_BASE_URL || 'https://api.paystack.co').replace(/\/$/, ''),
    callbackUrl: (process.env.PAYSTACK_CALLBACK_URL || (process.env.PUBLIC_BASE_URL ? `${process.env.PUBLIC_BASE_URL.replace(/\/$/, '')}/api/payments/callback/paystack` : '')).replace(/\/$/, ''),
  },
  // LEDGER_ONLY: the app only records; members pay a named facilitator's own bank account.
  // PARTNER_ESCROW is reserved for a future licensed-partner provider and is not implemented.
  fundsMode: (process.env.FUNDS_MODE === 'PARTNER_ESCROW' ? 'PARTNER_ESCROW' : 'LEDGER_ONLY') as 'LEDGER_ONLY' | 'PARTNER_ESCROW',
  uploadDir: process.env.UPLOAD_DIR || 'uploads',
  publicBaseUrl: process.env.PUBLIC_BASE_URL || '',
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: Number(process.env.SMTP_PORT || 465),
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  resendApiKey: process.env.RESEND_API_KEY || '',
  mailFrom: process.env.MAIL_FROM || '',
  termiiBaseUrl: (process.env.TERMII_BASE_URL || 'https://api.ng.termii.com').replace(/\/$/, ''),
  termiiApiKey: process.env.TERMII_API_KEY || '',
  termiiSenderId: process.env.TERMII_SENDER_ID || '',
  termiiWebhookSecret: process.env.TERMII_WEBHOOK_SECRET || '',
  // Shared secret for USSD / inbound-SMS webhooks (sent as ?key=... or x-webhook-key header)
  webhookSecret: process.env.WEBHOOK_SECRET || '',
  ussdShortCode: process.env.USSD_SHORT_CODE || '*384*00#',
  // The platform is a facilitator and never holds funds, so it takes no cut by default.
  ajoPlatformFeeRate: num(process.env.AJO_PLATFORM_FEE_RATE, 0),
  ccgbPlatformFeeRate: num(process.env.CCGB_PLATFORM_FEE_RATE, 0),
  transportBaseFee: num(process.env.TRANSPORT_BASE_FEE_NGN, 5000),
  transportRatePerKm: num(process.env.TRANSPORT_RATE_PER_KM, 250),
};

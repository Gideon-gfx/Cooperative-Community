# ÀJỌ: Community Co-operative

Default facilitator model: the **collector (Baba Àlàjọ) holds the money**. ÀJỌ records, verifies and shows every payment
(ledger, receipts, collector balance statements). An optional Paystack-powered collection/transfer mode is gated and
settles into the merchant's Paystack balance; it is not a segregated escrow facility (see launch requirements below).

| Folder | What |
|---|---|
| `ajo-backend` | Express + TypeScript + Prisma (MongoDB). API, cron jobs, USSD/SMS webhooks |
| `ajo-mobile` | Expo (React Native) app, also exported as the full web app at `/app` |
| `ajo-web` | Public website and entry point for the shared web app |

## Run it
```
# 1. MongoDB must be a replica set (Atlas works as is; local: mongod --replSet rs0, then rs.initiate())
cd ajo-backend && cp .env.example .env   # set DATABASE_URL, JWT_SECRET
npm run migrate        # prisma db push: creates collections + unique indexes
npm run dev            # API on :4000

cd ajo-mobile && npm run web                  # full app in a browser on :8082
```
The public website's **Log in** button opens the shared mobile/web app. The mobile/web app uses the hosted
API (`https://theccajo.com/api`) by default, including local browser development. To target a local backend,
set `EXPO_PUBLIC_API_URL` in `ajo-mobile/.env` (for example, `http://localhost:4000/api` in a browser).
Run `npm run web` from `ajo-mobile` to serve the app locally. `npm run build` from `ajo-backend` builds
the public site and exports the full Expo app to `/app`.
SMS delivery for notifications and account recovery requires `TERMII_API_KEY`. Account creation does not send a phone verification code.
Email delivery uses configured SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`) or Resend (`RESEND_API_KEY`, `MAIL_FROM`). Welcome, password-reset, transactional, payment, and push-notification emails use the ÀJỌ branded template. Human group-chat messages are emailed to the other members, including text or a voice-note link. Signing codes, temporary activation PINs, and USSD replies remain SMS-only.

### Hostinger production setup
Register `theccajo@gmail.com` in the production app first, using the admin's own strong password and contact details. After deployment, run these from the backend directory in Hostinger's terminal:
```
npm run promote:admin -- --confirm-production
npm run seed:demo -- --confirm-production
npm run test:smtp
```
The promotion script changes only that existing account's role. The demo seed creates or updates the three published demo accounts and resets their demo credentials. The SMTP test verifies the configured connection and sends one test message to `SMTP_USER`; it does not print the password.

To send the welcome email to existing accounts that have an email address, first run a dry run from `ajo-backend`:
```
npx ts-node --transpile-only scripts/backfill-welcome-emails.ts
```
Add `--send` to deliver. Successful deliveries are marked so future runs skip them. Accounts whose welcome emails were sent before delivery tracking was introduced are not distinguishable and will receive the backfill email again.

## iOS push notifications
The iOS app uses bundle ID `com.cooperativecommunity.ajo`. Push notifications are opt-in from **Settings** and cover
due and missed contributions, payout confirmations, payouts ready to record, and member payments awaiting verification.
The backend stores each signed-in device's Expo push token and removes tokens reported as unregistered by Expo.
The mobile app uses `https://theccajo.com/api` by default; local development can target another API by setting
`EXPO_PUBLIC_API_URL`. Production web exports use the configured API URL (or their own origin if none is set).
The EAS `preview` profile explicitly uses the hosted API, so preview builds can test against the live
Hostinger-hosted backend before production. Local development overrides do not change that profile.

Remote pushes do not work in Expo Go. From `ajo-mobile`, link the app to an Expo account/project and create a development
build on a physical iPhone:
```
npx eas-cli@latest init
npx eas-cli@latest build --platform ios --profile development
```
`eas init` adds the required `extra.eas.projectId` to `app.json`. EAS Build also needs an Apple Developer account and
APNs push credentials; EAS can manage those credentials during the build. Use that development build (not Expo Go) to
test notifications. The device must be signed in, opt in on the Settings screen, and be able to reach the backend API.

The web and mobile apps use email-address/password registration and sign-in (passwords must be at least 8 characters). Registration requires a phone number and country selection, but does not send a verification code. Phone numbers are collected as contact details; email/password sign-in does not verify ownership of the email inbox and is not Google OAuth.

## Tests
`npm test` (unit, fast) and `npm run test:int` (real services against an in-memory MongoDB replica set; first run downloads ~60 MB).

## Needs your accounts before launch
- **Termii** (SMS), set `TERMII_API_KEY`.
- **USSD**: a provider such as Africa's Talking. Point its callback at `POST /api/ussd?key=<WEBHOOK_SECRET>`; inbound SMS at `/api/sms/inbound?key=…`.
- **Paystack**: set `PAYSTACK_SECRET_KEY` and optionally `PAYSTACK_CALLBACK_URL` (defaults to `PUBLIC_BASE_URL/api/payments/callback/paystack`). In the Paystack dashboard register the webhook as `https://theccajo.com/api/payments/webhook/paystack` and subscribe to `charge.success`, `transfer.success`, `transfer.failed`, and `transfer.reversed`. Use the production API host `https://api.paystack.co`; the callback is `https://theccajo.com/api/payments/callback/paystack`. Ensure the account supports NGN transfers and has sufficient available balance. Transfer recipients and transfers are submitted individually; a batch can partially complete.
- **Ajo savings deposits**: for escrow groups, members start hosted Paystack checkout from the contribution screen. The callback and `charge.success` webhook verify and record the payment against the existing Ajo contribution and ledger; collector-custody groups retain their manual transfer/cash declaration flow. To test production checkout without opening live charges, set `PAYSTACK_TEST_MODE=true` with a Paystack `sk_test_` secret key. Live checkout remains unavailable until `PAYSTACK_POOLING_APPROVED=true` after merchant-use and custody approval.
- **Important funds limitation**: Paystack payments settle into the merchant's Paystack balance, and its Transfers API pays out from that balance. This is not a segregated or regulated escrow facility. The app's ledger and approval workflow do not change that legal/custody model. Keep `PAYSTACK_POOLING_APPROVED=false` until Paystack and counsel explicitly confirm that the intended pooled savings/settlement use and payout structure are permitted; enabling this gate does not itself create escrow. Transfers may also remain pending when Paystack requires OTP authorization; configure the Paystack account's transfer authorization workflow before enabling automated payouts.
- Yorùbá / Hausa / Igbo texts are drafts: have native speakers review `ajo-backend/src/lib/i18n.ts` and `ajo-mobile/src/i18n.ts`.
- Approve collectors and suppliers via the admin endpoints (`PATCH /api/auth/admin/collectors/:id/approve`, `PATCH /api/ccgb/admin/suppliers/:id/approve`).

# Demo Account Logins

Seeded demo accounts for testing the **Member**, **Collector**, and **Transporter** flows locally.

## Credentials

| Role | Full Name | Email | Password | Phone Number | PIN | Notes |
|---|---|---|---|---|---|---|
| **Member** | Demo Member | `member@demo.ccajo.com` | `DemoPass123!` | `+2348000000011` | `1234` | Standard cooperative member |
| **Collector** | Demo Collector | `collector@demo.ccajo.com` | `DemoPass123!` | `+2348000000012` | `1234` | Verified & approved collector (`collectorApproved: true`) |
| **Transporter** | Demo Transporter | `transporter@demo.ccajo.com` | `DemoPass123!` | `+2348000000013` | `1234` | Food pool delivery / logistics driver |

## How to Seed Locally

1. Ensure the backend database is running (from `ajo-backend/`):
   ```bash
   npm run dev:all
   ```
2. In another terminal, run the seed script from `ajo-backend/`:
   ```bash
   npm run seed:demo
   ```
   The script is idempotent and safe to run multiple times.

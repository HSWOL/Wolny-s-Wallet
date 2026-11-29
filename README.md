# Wolny's Wallet

Personal finance system for an investor: wallets, income and expenses, debts owed to and by people, investments with profit per period, company invoice codes with automatic commission, recurring reminders, suspected-duplicate detection, rich reports, and push notifications. Arabic (RTL) and English, dark and light mode, installable as a PWA.

## Stack
- **Server:** Node.js + Express (`server/`), MySQL/MariaDB via `mysql2`. Tables are created automatically on first start.
- **Client:** React + Vite (`client/`), built into `dist/` (committed, so the host does not need to build).

## Run locally
```bash
npm install
cp .env.example .env   # fill in DB credentials and the first admin password
npm run build          # builds the client into dist/
npm start              # http://localhost:3000
```

## Environment variables
| Name | Purpose |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MySQL connection (use `127.0.0.1` on Hostinger) |
| `ADMIN_USER`, `ADMIN_PASSWORD` | First login, created only when no user exists. Change it later from Settings → Security |
| `JWT_SECRET` | Session signing key (generated and stored in the DB if missing) |
| `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_SUBJECT` | Web push keys (generated and stored in the DB if missing) |
| `PORT` | Set by the host |

Secrets are never committed. On Hostinger they are set as Node.js environment variables.

## Accounting model (short)
Every balance is derived from transactions:
- `expense`, `income` (income can go to a wallet, to an investment's capital, or be owed by a person), `transfer`, `lend`, `borrow`, `repay_in`, `repay_out`, `invest_in`, `invest_out`.
- Optional transfer fee: charged to the person (added to the debt) or, between own wallets, deducted from the source wallet.
- Embedded transfer: pay from wallet A with money that comes from wallet B, in one transaction.
- Optional split into parts, each with amount, category and wallet (empty wallet = main wallet). Parts must add up to the total.
- Paying a code records a `lend` to the company and a commission `income` (from the Codes investment, owed by the company).

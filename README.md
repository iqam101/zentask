# Zen Task v2 — Zenthoz Technologies

Internal workspace for Zenthoz: clients, contracts and monthly billing, invoices with part payments, the company
ledger, Stripe payment links, WhatsApp/email to clients, tasks, team and company notes.

One Cloudflare Worker serves everything:

```
Browser ──> Worker "zentask" (wrangler.jsonc)
            ├── /        React app (Vite build in dist/)
            └── /api/*   Hono API → D1 database "zentask-db"
                                   → relay/zentask-mail.php on Hostinger (accounts@ / services@zenthoz.com)
```

## What's in it

| Area | What it does |
| --- | --- |
| **Dashboard** | V1 layout: greeting + clock + daily quote, live rates in LKR and world clocks (Settings → Dashboard), **Reminders** (invoices ready to send, contract reminder dates, company bills, overdue clients), upcoming client payments with WhatsApp reminder / call / mark paid. Cash balance, this month in/out, unpaid invoices, overdue and upcoming client payments, tasks this week, recent receipts, client posts. |
| **Clients** | Profile, businesses, contracts, **payment history per client** (tick months → one combined invoice, or *Invoice* on a single month), mark paid, reminders, tasks, notes & links, post schedule, message history, assigned Stripe links. |
| **CRM** | Opens the Zenthoz CRM (`CRM_URL` in `wrangler.jsonc`). Replaces the old Leads tab. |
| **Accounts** | **Ledger** (the Zenthoz-tab ledger: monthly B/F, running balance, owner loans, client credits, CSV), **Invoices & quotations**, **Receivables** (create monthly dues for all contracts), **Stripe links**, company bills, payroll. |
| **Invoices** | Edit + live A4 preview with Zenthoz header/footer, bank details and Stripe link; PDF download; email from accounts@zenthoz.com with preview and PDF attached; WhatsApp message preview → open in WhatsApp. |
| **Recurring billing** | Contracts marked *Recurring* get their next billing period automatically; *Monthly invoice* (on for social media) also prepares a draft invoice for each new month. A daily cron (06:00 Sri Lanka) does this; *Create this month's dues* runs it on demand. |
| **Part payments** | *Record payment → Part payment*: enter what the client paid. The amount is spread over the invoice lines in order, the matching months are marked paid/part-paid, a ledger income row is added, and a **balance invoice** is drafted for what's left with a note of what was received and when. The original is closed as "Balance moved". Undo works by deleting the balance invoice and then the payment. |
| **Tasks / Team / Company** | Tasks (internal and per client), employees and projects, quick notepads, links, service packages, websites and systems we built with their demo logins, reviews, goals, company documents. |
| **Plan Board** | What to do next, the expected outcome, steps and progress. Drag plans between To do next, In progress, On hold and Done. |
| **Payment received** | Enter one amount from a client; it pays their bills oldest first and shows what is still pending. Can be undone. |
| **Settings** | Change your name / email / password, add or reset admins, branding & bank details, invoice numbering, email mailboxes and automatic emails, Google Drive, AI (OpenRouter key), Cloudflare usage. |

Removed from V1: AI chat & AI tab, Gmail, the moving pet, the terminal banner, Google Drive browser, leads sheets,
flashboards, personal finance pages.

## Logins

Two admins are created by `migrations/0002_seed.sql` (Iqam and Nabeel, with the passwords you chose; only salted
PBKDF2 hashes are stored). Change them any time in **Settings → My account**, or reset another admin's password in
**Settings → Admins**.

Locked out completely? Make a new hash and write it to D1:

```bash
node scripts/hash-password.mjs "new password"
npx wrangler d1 execute DB --remote --command "UPDATE users SET password_hash='<hash>' WHERE email='<email>'"
```

## Deploy to Cloudflare (Iqam's account)

`wrangler.jsonc` pins Iqam's Cloudflare account (`5cd11787…`, iqam4000@…). Check Wrangler is signed in to it first
(`npx wrangler login` if not):

```bash
npx wrangler whoami
```

1. **Install**

   ```bash
   npm install
   ```

2. **Database** — nothing to create by hand: the first deploy (step 5, or the Workers Builds run) creates the D1
   database `zentask-db` automatically. Deploy once before steps 3–4.

3. **Create the tables, admins and Stripe plans**

   ```bash
   npm run db:migrate:remote
   ```

4. **Bring over the V1 data** (clients, contracts, payments, ledger, invoices, employees, notes…). V1's data is in its
   Supabase project. In Supabase → SQL Editor run a query that returns every public table as one JSON object
   (`select json_object_agg(table_name, …)`), download the result as CSV, save it as `.migration/v1-supabase.csv`
   and convert it:

   ```bash
   node scripts/import-v1.mjs .migration/v1-supabase.csv
   ```

   (A SQL dump of a V1 database also works: `node scripts/import-v1.mjs v1.sql`.)

   ```bash
   npm run db:import:remote
   ```

   `.migration/` is gitignored because it contains client data. The import keeps V1 ids, marks V1 "paid" months as
   paid, links V1 payment-invoices to their months, turns old per-client Stripe links into assigned links, and keeps
   the bundled Zenthoz header/footer images.

5. **Deploy**

   ```bash
   npm run deploy
   ```

   Or connect GitHub for automatic deploys: Cloudflare dashboard → Workers & Pages → Create → Import a repository →
   this repo. Build command `npm ci && npm run build`, deploy command `npm run deploy:ci` (applies any new
   `migrations/` file to the live database, then deploys).

6. **Email**: in Zen Task, open Settings → Email and follow the three steps (download the mail file, upload it to
   `public_html` on Hostinger, save both mailbox passwords). WhatsApp and PDF download work without it.
7. **Cloudflare usage**: Settings → Cloudflare usage explains the read-only token it needs.

## Develop locally

```bash
npm run db:migrate:local
```

```bash
npm run build && npm run dev:api
```

Open http://localhost:8787. For hot reload, run `npm run dev:api` and `npm run dev` together and open
http://localhost:5173 (Vite forwards `/api` to Wrangler). Locally no email is set up, so nothing can be sent.

## Code map

```
migrations/          D1 schema (0001) and starting data (0002: admins, Stripe plans, settings)
worker/index.ts      API routes (auth, admins, settings, dashboard, clients, receivables, invoices, email, CRUD)
worker/billing.ts    invoice totals, part-payment allocation, balance invoices, monthly dues
worker/crud.ts       whitelisted table CRUD (columns read from the schema)
worker/auth.ts       PBKDF2 passwords, HttpOnly session cookie
worker/receipts.ts   one client payment across many bills
worker/ai.ts         OpenRouter key and AI drafts
worker/email.ts      Hostinger email (accounts@, services@) + message log
src/pages/           Dashboard, Clients, ClientDetail, Accounts, InvoicePage, Tasks, Team, Company, Settings
src/components/      UI kit, Ledger, InvoiceDocument (A4), Email/WhatsApp dialogs, RecordPayment
scripts/             import-v1.mjs (V1 → v2 data), hash-password.mjs
public/brand/        Zenthoz header, footer, logo, icon
```

## Updating (from any computer)

Pushing to `main` on GitHub is the whole release: Cloudflare Workers Builds (Iqam's account) builds the app, applies
any new file in `migrations/` to the live database, and deploys. No Wrangler login or local commands are needed.

This needs the Workers Builds **deploy command** set to `npm run deploy:ci` (Cloudflare dashboard → Workers & Pages →
zentask → Settings → Build). With the old `npx wrangler deploy`, the code deploys but database changes don't, and you
would have to run `npm run db:migrate:remote` yourself.

Database changes always go in a **new** numbered file in `migrations/` (e.g. `0005_….sql`). Never edit a migration
that has already been applied: D1 records which files ran and won't run an edited one again. Never put
`db:import:remote` in a build: it is the one-time V1 import.

The sidebar shows "Updated <date, time>" — the time the running version was built — so you can tell whether the
live site has the latest push.

# Zen Task (Zenthoz Technologies)

One Cloudflare Worker `zentask` (Hono API in `worker/`, React + Vite + Tailwind UI in `src/`) with one D1 database
`zentask-db`. See README.md for features and the code map.

## How releases work

- Pushing to `main` on GitHub (`iqam101/zentask`) releases the app. Cloudflare Workers Builds, in Iqam's Cloudflare
  account (`5cd117878e0b3b148791f05ed04f9b79`, pinned in `wrangler.jsonc`), runs `npm ci && npm run build`, then
  `npm run deploy:ci`, which applies new `migrations/` files to the live database and deploys.
- So no Wrangler login or remote commands are needed on this computer. Don't run `wrangler deploy` or
  `--remote` database commands unless the user asks for them. Never deploy to any other Cloudflare account.
- Before pushing, run `npm run typecheck` and `npm run build`. Both must pass, or the Cloudflare build fails and
  nothing goes live.

## Database changes

- Every schema or data change goes in a **new** numbered file: `migrations/0005_<what>.sql`, `0006_…`, and so on.
  Never edit a migration that has already been pushed: D1 records which files ran and won't run an edited one again.
- Write migrations so they are safe on the live data: `INSERT … WHERE NOT EXISTS`, `INSERT OR IGNORE`, and no
  `DELETE` without a precise `WHERE`.
- Test locally first: `npm run db:migrate:local`, then `npm run build && npm run dev:api`, and open
  http://localhost:8787.
- `npm run db:import:remote` is the one-time V1 import. Never run it again and never add it to a build.
  `.migration/` holds client data, is gitignored, and must never be committed.

## Business rules

- Recurring (automatic monthly or yearly dues): Maintenance, Social Media Management, Travel Management System and
  Hamdhan's yearly "Other". Web Development is always one-off; the API forces this when a contract is saved.
- Social Media Management also gets a draft invoice prepared each month (`auto_invoice`). A daily cron at 00:30 UTC
  (6:00 AM Sri Lanka) creates the dues and draft invoices.
- Invoices link their lines to billing periods with `payment_id`, so paying an invoice marks those months paid.
  Part payments create a balance invoice.
- Payments owed are always shown per client, and totals count everything due up to the end of
  the current month (`monthEnd()` in `worker/env.ts`), never later months.
  Use `COLLECTABLE` in `worker/billing.ts` for any query about money owed: it leaves out deactivated clients and
  charges outside a contract's dates (before billing starts, or after a fixed-term contract ended).
- A client with a current Maintenance or other automatically billed contract is always "Recurring", whatever was picked
  on the client (`CLIENT_TYPE` in `worker/billing.ts`).
- Deactivated clients are not billed. When activated again, billing resumes that month (`clients.status_changed_at`).
- The look follows V1 (`../ZentaskV1`): greeting header on every page, full-width pages, purple sidebar, row lists.
- Admins are Iqam and Nabeel. Never commit passwords, tokens or `.dev.vars`.

## One payment across many bills

- `src/lib/receive.ts` decides what an amount pays (oldest first) for both the dialog and `worker/receipts.ts`; keep it the
  only place. Each amount is one `client_receipts` row and one ledger entry; its parts are `invoice_payments.receipt_id`.
- Undo a receipt as a whole. Invoices with no month linked are left out, because they may repeat a month already owed.

## Plan Board, logos and AI

- Plans are in `plans` (`src/pages/PlanBoard.tsx`). Client logos: files in `public/clients/`, or a small picture in
  `clients.logo_url` (checked by `worker/logo.ts`).
- The OpenRouter key is encrypted in `app_secrets` (`worker/ai.ts`). AI runs only when someone clicks an AI button.

## Websites and systems

- Zenthoz → Websites / Systems: `demo_sites`, `worker/demos.ts`, `src/components/DemoSites.tsx`. Demo passwords are encrypted
  with the same key as `app_secrets`; keep the table out of `TABLES` in `crud.ts`, and never put real client logins in tests.

## Google Drive

- `worker/drive.ts` (`/api/drive/*`, admins only) and `src/pages/Drive.tsx`. One shared Google account, connected in
  Settings → Google Drive. The encrypted refresh token is in `drive_connection`; never put it in `settings`.
- Needs the Worker secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (type Secret in the Cloudflare dashboard).
  Changing the client secret means connecting again.
- Deleting only moves files to Google's trash. Invoice PDFs go to Invoices / client / year in My Drive, and saving an
  invoice again replaces the same file.

## Email

- `worker/email.ts` sends through two Hostinger mailboxes: accounts@zenthoz.com (invoices, payments) and
  services@zenthoz.com (contracts, quotations, everything else). Cloudflare can't reach Hostinger's mail servers, so
  each email is posted, signed (HMAC), to `relay/zentask-mail.php` on the Hostinger website. Admins download that file,
  with its key filled in, from Settings → Email. If it changes, raise `MAIL_VERSION`; it must be uploaded again.
- Mailbox passwords, the relay key and the Cloudflare token are encrypted in `app_secrets` (`worker/secrets.ts`), with a
  key made from `GOOGLE_CLIENT_SECRET`. Never put them in `settings`. Changing that secret means entering them again.
- `worker/autoEmails.ts`: automatic emails, off until an admin turns them on. Each reason is claimed in
  `email_auto_log` before sending, so nothing goes out twice. Email texts are in `src/lib/mailText.ts`, shared by both sides.
- Each client can have their own address, CC and greeting (`email_to`, `email_cc`, `email_greeting`), used by automatic emails too.
- Never test against real clients. Use a local copy with changed client emails and a stand-in for the mail file.

## Cloudflare usage

- Keep database use low: no writes when a page loads, no query without an index on a growing table, and write a row only
  when it changes. The browser reuses page data for up to a minute (`src/lib/api.ts`); any change clears it.
- `worker/usage.ts` reads Cloudflare's analytics with a token that only has Account Analytics: Read.
  When you add a table, add it to `PARTS` there.

## Look, motion and touch
- Timings live in `src/lib/motion.ts` (`EASE`, `animate`, `useFlip`) and as CSS variables in `src/index.css`. Reuse them; move only transform, scale and opacity; everything must respect reduced motion.
- Phones first: anything pressable is about 44px (`Button` sizes do this; add `hit` to small icon buttons and text links). `CheckBox`, `Tabs`, `Modal`, `Spinner` and toasts in `src/components/ui.tsx` already have their motion.
- Use `await ask('Remove this? What happens next.')` or `await confirmDelete(...)`, never `window.confirm`.
- References: 21ar/open-ui (interaction guides), emilkowalski/vaul (sheet timing), emilkowalski/sonner (toasts). Nothing is copied from them and no library was added.

## Ads and SEO
- `worker/marketing.ts` (`/api/marketing/*`), `src/pages/Ads.tsx`, `src/pages/Seo.tsx`. The Google Sheet "Zenthoz Marketing Planner" is the source: its lists are read
  live through the Drive sign-in (`SheetList`), never copied to D1. Only posts are copied (`content_posts`), hourly or with the button.
- A row whose "Where" says "Scheduled in Meta" gets status `meta`: it goes out from Business Suite, shows in the calendar and can't be approved here.
- Rejecting a post or ad saves the reason in `content_feedback` and rewrites `Zen Task feedback.txt` in the marketing Drive folder, which the Claude task reads. A rejected post returns to `waiting` only when its sheet row changes.
- Approve first, then it posts: a post goes out only with status `approved`, exactly as approved. The 15-minute cron publishes to Facebook and Instagram; over 6 hours late becomes
  `missed`. Anything that stopped half way becomes `failed`, for a person to check. Never add code that creates, starts or pays for ads.
- Files, designs and the daily Claude task's instructions are in `D:\Zenthoz\Marketing` on Iqam's computer (PLAN.md there has the offer, tone and rules).

## Android app
- `android/`: a small native shell (no framework) around the live site, so web releases show up in the app without a new APK. It adds file saving (`ZenApp` bridge, `src/lib/native.ts`), uploads,
  links that open other apps, an offline screen and notifications. `AlertWorker` asks `/api/alerts` (`worker/alerts.ts`) about every 30 minutes with the app's sign-in; each alert id shows once.
- Build: `cd android && ./gradlew assembleRelease` (JDK 17). The signing key is in `D:\Zenthoz\ZenTask-signing`, never in git; without it updates can't be installed over the old app. Raise `versionCode` each time.
- The debug build is a separate "Zen Task TEST" app for a local copy on port 8791 (`adb reverse tcp:8791 tcp:8791`).

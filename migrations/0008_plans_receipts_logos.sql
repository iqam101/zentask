-- Plan Board, one payment across many bills, client logos, email defaults per client, and indexes that cut rows read.

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  details TEXT,                                      -- what we need to do
  outcome TEXT,                                      -- expected outcome
  status TEXT NOT NULL DEFAULT 'todo',               -- todo | doing | hold | done
  priority TEXT NOT NULL DEFAULT 'medium',           -- low | medium | high
  owner TEXT,
  due_date TEXT,
  steps TEXT NOT NULL DEFAULT '[]',                  -- [{id,text,done}]
  progress INTEGER NOT NULL DEFAULT 0,               -- 0-100, used when there are no steps
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

INSERT OR IGNORE INTO plans (id, title, details, outcome, steps) VALUES
  ('pl_christmas_us', 'Christmas offer ads for the US',
   'Create Facebook ads with a Christmas offer, targeting the US: a website for just USD 450 with 1 year of free hosting.',
   'New website clients from the US.',
   '[{"id":"s1","text":"Create the Christmas offer ads","done":false},{"id":"s2","text":"Set the Facebook audience to the US","done":false},{"id":"s3","text":"Publish the ads","done":false}]'),
  ('pl_whatsapp_ad', 'WhatsApp service ad to share',
   'Create a service ad that can be shared on WhatsApp, with the WhatsApp link and the portfolio.',
   'One ready ad that anyone can forward, leading straight to our WhatsApp and portfolio.',
   '[{"id":"s1","text":"Create the service ad","done":false},{"id":"s2","text":"Add the WhatsApp link","done":false},{"id":"s3","text":"Add the portfolio","done":false}]'),
  ('pl_leads', 'Resume the leads work', 'Pick the leads work up again.', NULL, '[]');

-- A payment from a client, however many bills it covered.
CREATE TABLE IF NOT EXISTS client_receipts (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  paid_date TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'bank_transfer',
  reference TEXT,
  note TEXT,
  breakdown TEXT NOT NULL DEFAULT '[]',              -- [{label,month,invoice_id,invoice_number,period_id,owed,pays}]
  ledger_entry_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_client_receipts_client ON client_receipts(client_id);
ALTER TABLE invoice_payments ADD COLUMN receipt_id TEXT;

ALTER TABLE clients ADD COLUMN logo_url TEXT;
ALTER TABLE clients ADD COLUMN email_to TEXT;        -- send emails here instead of clients.email
ALTER TABLE clients ADD COLUMN email_cc TEXT;
ALTER TABLE clients ADD COLUMN email_greeting TEXT;  -- first line of emails, e.g. "Dear Ms Perera,"

-- Logos and addresses from the clients' own websites (linked on zenthoz.com/work.html)
UPDATE clients SET logo_url = '/clients/airkingdom.png', website = CASE WHEN COALESCE(website,'') = '' THEN 'https://airkingdomtravels.com' ELSE website END WHERE id = 'f83bd828-07e7-4b6e-8c0e-c266119b26b5';
UPDATE clients SET logo_url = '/clients/aspire.png', website = CASE WHEN COALESCE(website,'') = '' THEN 'https://aspirecorporatesolutions.lk' ELSE website END WHERE id = 'd43b6869-df0b-42cd-8de4-02119471e8b2';
UPDATE clients SET logo_url = '/clients/global-logistics.png', website = CASE WHEN COALESCE(website,'') = '' THEN 'https://globallogistics.lk' ELSE website END WHERE id = 'af949e12-9f18-4f13-af39-04669e46bc85';
UPDATE clients SET logo_url = '/clients/hamdhans.jpg', website = CASE WHEN COALESCE(website,'') = '' THEN 'https://hamdhanstravels.com' ELSE website END WHERE id = 'dabe4d24-3849-4923-b08c-28ad01c27151';
UPDATE clients SET logo_url = '/clients/nikah-noor.png', website = CASE WHEN COALESCE(website,'') = '' THEN 'https://nikahnoor.lk' ELSE website END WHERE id = 'cd0c3249-88e6-403d-b95b-4bd275a1f7a0';

-- These queries used to scan whole tables, which counts every row against Cloudflare's daily limit.
CREATE INDEX IF NOT EXISTS idx_invoice_payments_client ON invoice_payments(client_id);
CREATE INDEX IF NOT EXISTS idx_message_log_invoice ON message_log(invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_payments_open ON payments(due_date) WHERE status IN ('pending','overdue','partial');

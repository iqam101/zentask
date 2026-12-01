-- Zen Task v2 schema (Cloudflare D1 / SQLite)
-- Business tables keep the V1 column names so V1 data imports 1:1 (see scripts/import-v1.mjs).

-- ───────────── Auth ─────────────
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,               -- SHA-256 of the session token
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- Key/value settings: branding, bank, email, invoice numbering
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ───────────── Clients ─────────────
CREATE TABLE clients (
  id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL,
  designation TEXT,
  business_name TEXT,
  nature_of_business TEXT,
  business_address TEXT,
  initial_meeting_date TEXT,
  phone_number TEXT,
  phone_whatsapp TEXT,
  email TEXT,
  products_services TEXT,
  company_description TEXT,
  client_info_drive TEXT,
  about TEXT,
  facebook TEXT, instagram TEXT, linkedin TEXT, gmb TEXT, twitter TEXT, pinterest TEXT,
  tiktok TEXT, youtube TEXT, tripadvisor TEXT, linktree TEXT, bluesky TEXT,
  website TEXT,
  client_type TEXT NOT NULL DEFAULT 'recurring',     -- recurring | one_time
  client_status TEXT NOT NULL DEFAULT 'active',      -- active | inactive
  billing_mode TEXT NOT NULL DEFAULT 'shared',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE client_businesses (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  business_name TEXT NOT NULL,
  business_address TEXT,
  nature_of_business TEXT,
  products_services TEXT,
  company_description TEXT,
  phone_number TEXT,
  email TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_client_businesses_client ON client_businesses(client_id);

CREATE TABLE client_notes (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_client_notes_client ON client_notes(client_id);

CREATE TABLE client_resources (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_client_resources_client ON client_resources(client_id);

CREATE TABLE client_post_dates (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  post_date TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_client_post_dates_client ON client_post_dates(client_id);

CREATE TABLE contracts (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  contract_type TEXT NOT NULL,
  contract_date TEXT NOT NULL,
  contract_period_months INTEGER NOT NULL DEFAULT 12,
  expiry_date TEXT,
  reminder_date TEXT,
  contract_file_url TEXT,
  payment_amount REAL,
  payment_due_date TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_ongoing INTEGER NOT NULL DEFAULT 0,
  billing_frequency TEXT NOT NULL DEFAULT 'monthly',  -- monthly | quarterly | yearly | one_time
  billing_start_date TEXT,
  billing_day INTEGER,
  website_transferred INTEGER NOT NULL DEFAULT 0,
  website_url TEXT,
  website_transfer_date TEXT,
  website_notes TEXT,
  covers_all_businesses INTEGER NOT NULL DEFAULT 1,
  business_ids TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_contracts_client ON contracts(client_id);

-- Billing periods (one row per month/period that a client owes)
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  amount_paid REAL NOT NULL DEFAULT 0,
  manual_paid REAL NOT NULL DEFAULT 0,             -- paid outside invoices (Mark paid)
  due_date TEXT NOT NULL,
  paid_date TEXT,
  payment_month TEXT,
  status TEXT NOT NULL DEFAULT 'pending',            -- pending | partial | paid | overdue | free
  invoice_id TEXT,
  notes TEXT,
  is_free INTEGER NOT NULL DEFAULT 0,
  free_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_payments_contract ON payments(contract_id);
CREATE INDEX idx_payments_due ON payments(due_date);

-- ───────────── Invoices & quotations ─────────────
CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  doc_type TEXT NOT NULL DEFAULT 'invoice',          -- invoice | quotation
  invoice_number TEXT,
  client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'Invoice',
  invoice_date TEXT NOT NULL DEFAULT (date('now')),
  due_date TEXT,
  client_snapshot TEXT NOT NULL DEFAULT '{}',
  line_items TEXT NOT NULL DEFAULT '[]',             -- [{id,name,description,quantity,unit_price,payment_id?,amount_paid?}]
  subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  tax_percent REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  amount_paid REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'LKR',
  status TEXT NOT NULL DEFAULT 'draft',              -- draft | sent | partial | paid | carried_forward | void
  payment_details TEXT,
  contact_details TEXT,
  thank_you_note TEXT,
  notes TEXT,
  stripe_link_url TEXT,
  parent_invoice_id TEXT,                            -- set on a balance invoice: the invoice it continues
  balance_invoice_id TEXT,                           -- set on a part-paid invoice: the invoice that carries its balance
  show_director_signature INTEGER NOT NULL DEFAULT 1,
  show_client_signature INTEGER NOT NULL DEFAULT 0,
  branding_override TEXT,
  sent_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_invoices_client ON invoices(client_id);
CREATE INDEX idx_invoices_status ON invoices(status);

CREATE TABLE invoice_payments (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  client_id TEXT,
  amount REAL NOT NULL,
  paid_date TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'bank_transfer',      -- bank_transfer | cash | stripe | cheque | other
  reference TEXT,
  note TEXT,
  ledger_entry_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_invoice_payments_invoice ON invoice_payments(invoice_id);

-- ───────────── Stripe payment links ─────────────
CREATE TABLE stripe_links (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',            -- website_maintenance | system_maintenance | other
  tier TEXT,
  amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'LKR',
  interval TEXT NOT NULL DEFAULT 'monthly',          -- monthly | yearly | one_time
  url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE client_stripe_links (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  stripe_link_id TEXT NOT NULL REFERENCES stripe_links(id) ON DELETE CASCADE,
  custom_url TEXT,                                   -- optional client-specific link overriding the plan link
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (client_id, stripe_link_id)
);

-- Sent emails and prepared WhatsApp messages
CREATE TABLE message_log (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,                             -- email | whatsapp
  client_id TEXT,
  invoice_id TEXT,
  recipient TEXT,
  subject TEXT,
  body TEXT,
  status TEXT NOT NULL DEFAULT 'sent',               -- sent | failed | prepared
  error TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_message_log_client ON message_log(client_id);

-- ───────────── Accounts / ledger ─────────────
CREATE TABLE company_ledger (
  id TEXT PRIMARY KEY,
  entry_date TEXT NOT NULL,
  description TEXT NOT NULL,
  income REAL NOT NULL DEFAULT 0,
  expense REAL NOT NULL DEFAULT 0,
  is_bbf INTEGER NOT NULL DEFAULT 0,
  category TEXT,
  client_id TEXT,
  invoice_payment_id TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_ledger_date ON company_ledger(entry_date);

CREATE TABLE company_owner_loans (
  id TEXT PRIMARY KEY,
  month_start TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'taken',           -- taken | returned
  reason TEXT,
  amount REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE company_client_credits (
  id TEXT PRIMARY KEY,
  month_start TEXT NOT NULL,
  client_name TEXT NOT NULL,
  reason TEXT,
  amount REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE company_expenses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'LKR',
  due_date TEXT,
  frequency TEXT NOT NULL DEFAULT 'monthly',
  is_paid INTEGER NOT NULL DEFAULT 0,
  paid_date TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ───────────── Team ─────────────
CREATE TABLE employees (
  id TEXT PRIMARY KEY,
  employee_name TEXT NOT NULL,
  position TEXT,
  email TEXT,
  phone TEXT,
  address TEXT,
  skills TEXT,
  cv_url TEXT,
  contract_url TEXT,
  is_hired INTEGER NOT NULL DEFAULT 0,
  hire_date TEXT,
  notes TEXT,
  bank_name TEXT,
  bank_account_number TEXT,
  bank_branch TEXT,
  is_intern INTEGER NOT NULL DEFAULT 0,
  internship_start_date TEXT,
  internship_end_date TEXT,
  salary_type TEXT DEFAULT 'monthly_fixed',
  salary_rate REAL DEFAULT 0,
  salary_unit_label TEXT,
  next_payment_date TEXT,
  recruitment_source TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE employee_payments (
  id TEXT PRIMARY KEY,
  employee_id TEXT REFERENCES employees(id) ON DELETE CASCADE,
  employee_name TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  payment_type TEXT NOT NULL DEFAULT 'monthly',
  payment_date TEXT NOT NULL DEFAULT (date('now')),
  month_year TEXT,
  description TEXT,
  is_paid INTEGER NOT NULL DEFAULT 0,
  paid_date TEXT,
  units_count REAL,
  unit_rate REAL,
  unit_label TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE employee_projects (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  project_name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'in_progress',
  deadline TEXT,
  is_completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ───────────── Work ─────────────
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  due_date TEXT,
  priority TEXT NOT NULL DEFAULT 'medium',           -- low | medium | high
  is_completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  client_id TEXT REFERENCES clients(id) ON DELETE CASCADE,
  assignee TEXT,
  category TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_tasks_client ON tasks(client_id);

CREATE TABLE quotation_packages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT,
  description TEXT,
  price REAL NOT NULL DEFAULT 0,
  unit TEXT DEFAULT 'package',
  included_items TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE important_links (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  description TEXT,
  category TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE company_goals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  target_amount REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'LKR',
  period_start TEXT,
  period_end TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE platform_reviews (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL DEFAULT 'google',
  reviewer_name TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 5,
  review_text TEXT,
  review_date TEXT,
  review_url TEXT,
  is_client INTEGER NOT NULL DEFAULT 0,
  client_id TEXT,
  responded INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE company_documents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  doc_type TEXT NOT NULL DEFAULT 'other',
  file_url TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE sticky_notepads (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'yellow',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE sticky_notes (
  id TEXT PRIMARY KEY,
  notepad_id TEXT NOT NULL REFERENCES sticky_notepads(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  deadline TEXT,
  completed INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Requested on 2026-12-03:
--   1. Web development is a one-off project, not a monthly bill (only Maintenance recurs).
--   2. Airkingdom: add the November 2026 social media invoice.

-- 1. Web development contracts: one-off, never billed automatically.
UPDATE contracts
SET billing_frequency = 'one_time', is_ongoing = 0, auto_bill = 0, auto_invoice = 0,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE lower(contract_type) LIKE '%web%dev%';

-- Remove the unpaid monthly web-development dues that were generated for it.
-- Kept: anything paid or part-paid, anything on an invoice, and instalments you entered with a note
-- (e.g. "Advance payment", "Final payment").
DELETE FROM payments
WHERE status IN ('pending', 'overdue')
  AND COALESCE(amount_paid, 0) = 0
  AND invoice_id IS NULL
  AND COALESCE(notes, '') = ''
  AND contract_id IN (SELECT id FROM contracts WHERE lower(contract_type) LIKE '%web%dev%');

-- 2. Airkingdom Travels and Tours — Social Media Management, November 2026 (LKR 25,000, due 15 Nov).
-- Drop duplicate unpaid months of this service first (one per month is kept).
DELETE FROM payments
WHERE contract_id = 'f863e040-d75b-444c-a04d-64425d6600d4'
  AND status IN ('pending', 'overdue') AND COALESCE(amount_paid, 0) = 0 AND invoice_id IS NULL
  AND EXISTS (
    SELECT 1 FROM payments q
    WHERE q.contract_id = payments.contract_id AND q.id <> payments.id
      AND substr(COALESCE(q.payment_month, q.due_date), 1, 7) = substr(COALESCE(payments.payment_month, payments.due_date), 1, 7)
      AND (q.invoice_id IS NOT NULL OR q.status IN ('paid', 'partial') OR q.rowid < payments.rowid)
  );

INSERT INTO payments (id, contract_id, amount, due_date, payment_month, status, notes)
SELECT 'pay_smm_airkingdom_2026_11', 'f863e040-d75b-444c-a04d-64425d6600d4', 25000, '2026-11-15', '2026-11-01', 'overdue', NULL
WHERE EXISTS (SELECT 1 FROM contracts WHERE id = 'f863e040-d75b-444c-a04d-64425d6600d4')
  AND NOT EXISTS (
    SELECT 1 FROM payments WHERE contract_id = 'f863e040-d75b-444c-a04d-64425d6600d4'
      AND substr(COALESCE(payment_month, due_date), 1, 7) = '2026-11'
  );

-- The November period to invoice (the one just added, or one that already existed and is not invoiced or paid).
CREATE TABLE _nov_smm AS
SELECT id, amount - COALESCE(amount_paid, 0) AS due
FROM payments
WHERE contract_id = 'f863e040-d75b-444c-a04d-64425d6600d4'
  AND substr(COALESCE(payment_month, due_date), 1, 7) = '2026-11'
  AND invoice_id IS NULL AND status IN ('pending', 'overdue', 'partial')
ORDER BY rowid LIMIT 1;

-- Draft invoice, numbered like every other invoice (next number from Settings → Invoices).
INSERT INTO invoices (
  id, doc_type, invoice_number, client_id, title, invoice_date, due_date, client_snapshot, line_items,
  subtotal, discount, tax_percent, total, amount_paid, currency, status, payment_details, thank_you_note, notes,
  stripe_link_url, show_director_signature, created_by
)
SELECT
  'inv_airkingdom_smm_2026_11',
  'invoice',
  COALESCE(json_extract(s.value, '$.prefix'), 'INV') || '-' || strftime('%Y', 'now') || '-' || printf('%04d', COALESCE(json_extract(s.value, '$.next_number'), 1)),
  cl.id,
  'Invoice — November 2026',
  date('now'),
  date('now', '+' || COALESCE(json_extract(s.value, '$.default_due_days'), 7) || ' days'),
  json_object(
    'client_name', COALESCE(cl.client_name, ''),
    'business_name', COALESCE(cl.business_name, ''),
    'business_address', COALESCE(cl.business_address, ''),
    'email', COALESCE(cl.email, ''),
    'phone_number', COALESCE(NULLIF(cl.phone_whatsapp, ''), cl.phone_number, '')
  ),
  json_array(json_object(
    'id', 'li_smm_airkingdom_2026_11',
    'name', 'Social Media Management',
    'description', 'Social Media Management — November 2026',
    'quantity', 1,
    'unit_price', nov.due,
    'payment_id', nov.id
  )),
  nov.due, 0, 0, nov.due, 0,
  COALESCE(json_extract(s.value, '$.currency'), 'LKR'),
  'draft',
  (SELECT trim(
     COALESCE('Bank: ' || NULLIF(json_extract(value, '$.bank'), '') || char(10), '') ||
     COALESCE('Account Name: ' || NULLIF(json_extract(value, '$.account_name'), '') || char(10), '') ||
     COALESCE('Account Number: ' || NULLIF(json_extract(value, '$.account_number'), '') || char(10), '') ||
     COALESCE('Branch: ' || NULLIF(json_extract(value, '$.branch'), '') || char(10), '') ||
     COALESCE('SWIFT: ' || NULLIF(json_extract(value, '$.swift'), ''), ''),
     char(10)) FROM settings WHERE key = 'bank'),
  COALESCE(json_extract(s.value, '$.thank_you_note'), 'Thank you for your business!'),
  COALESCE(json_extract(s.value, '$.terms'), ''),
  (SELECT COALESCE(csl.custom_url, sl.url) FROM client_stripe_links csl JOIN stripe_links sl ON sl.id = csl.stripe_link_id
   WHERE csl.client_id = cl.id AND COALESCE(csl.custom_url, sl.url) IS NOT NULL ORDER BY sl.sort_order LIMIT 1),
  1,
  'Monthly billing'
FROM _nov_smm nov
JOIN clients cl ON cl.id = 'f83bd828-07e7-4b6e-8c0e-c266119b26b5'
JOIN settings s ON s.key = 'invoice';

-- Use up that invoice number and link the November period to the invoice.
UPDATE settings
SET value = json_set(value, '$.next_number', COALESCE(json_extract(value, '$.next_number'), 1) + 1),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE key = 'invoice' AND EXISTS (SELECT 1 FROM invoices WHERE id = 'inv_airkingdom_smm_2026_11');

UPDATE payments SET invoice_id = 'inv_airkingdom_smm_2026_11', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id IN (SELECT id FROM _nov_smm) AND EXISTS (SELECT 1 FROM invoices WHERE id = 'inv_airkingdom_smm_2026_11');

DROP TABLE _nov_smm;

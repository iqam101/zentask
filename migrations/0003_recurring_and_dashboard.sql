-- Recurring billing + monthly invoices, dashboard rates/clocks, and two data fixes requested on 2026-12-02.

-- auto_bill:    create the next billing period automatically (daily job + "Create this month's dues").
-- auto_invoice: also prepare a draft invoice for the client when the new month's period is created.
ALTER TABLE contracts ADD COLUMN auto_bill INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contracts ADD COLUMN auto_invoice INTEGER NOT NULL DEFAULT 0;

-- Existing retainers keep billing automatically: ongoing contracts, maintenance and social media.
-- (One-off projects that V1 stored as "monthly", e.g. web development, are left manual.)
UPDATE contracts SET auto_bill = 1
WHERE is_active = 1
  AND COALESCE(billing_frequency, '') NOT IN ('', 'one_time')
  AND (is_ongoing = 1 OR contract_type IN ('Maintenance', 'Social Media Management'));

-- Social media is billed every month with an invoice ready for each new month.
UPDATE contracts SET auto_bill = 1, auto_invoice = 1
WHERE is_active = 1 AND contract_type = 'Social Media Management';

-- Airkingdom Travels and Tours — Social Media Management: LKR 25,000 every month, due on the 15th, no end date.
UPDATE contracts
SET payment_amount = 25000, billing_frequency = 'monthly', billing_day = 15, is_ongoing = 1, expiry_date = NULL,
    auto_bill = 1, auto_invoice = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id = 'f863e040-d75b-444c-a04d-64425d6600d4';

-- Start the recurring run at December 2026 (V1 stopped at October; November is left for you to add if it is owed).
INSERT OR IGNORE INTO payments (id, contract_id, amount, due_date, payment_month, status, notes)
SELECT 'pay_smm_airkingdom_2026_12', id, 25000, '2026-12-15', '2026-12-01', 'pending', NULL
FROM contracts WHERE id = 'f863e040-d75b-444c-a04d-64425d6600d4';

-- Airkingdom Travels and Tours — remove the Email Inbox Plan (contract and its payment history).
DELETE FROM payments WHERE contract_id = '66898ddc-6cee-4a3a-a2dc-efb3b3f060d0';
DELETE FROM contracts WHERE id = '66898ddc-6cee-4a3a-a2dc-efb3b3f060d0';

-- Dashboard: live exchange rates (shown in LKR) and world clocks, as on V1.
INSERT OR IGNORE INTO settings (key, value) VALUES (
  'dashboard',
  '{"currencies":["USD","GBP","AED","EUR"],"clocks":["America/Los_Angeles","Asia/Dubai","Europe/London","Europe/Berlin"]}'
);

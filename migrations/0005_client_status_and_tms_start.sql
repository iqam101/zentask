-- Requested on 2026-12-23: activate / deactivate clients, and stop charges showing outside a contract's dates.

-- When a client was last activated or deactivated. Billing resumes from that month, so the months
-- a client was inactive are never billed when they are activated again.
ALTER TABLE clients ADD COLUMN status_changed_at TEXT;

-- Airkingdom Travels and Tours — Travel Management System: monthly billing starts on 5 March 2027
-- (the first period in the V1 schedule, after the one-time payment of September 2026).
UPDATE contracts
SET billing_start_date = '2027-03-05', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id = 'b9c8e99b-2075-43e5-bf5c-721c0258b823'
  AND (billing_start_date IS NULL OR billing_start_date < '2027-03-05');

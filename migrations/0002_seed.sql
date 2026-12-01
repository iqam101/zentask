-- Starting data: admins, Stripe plans, default settings.
-- Passwords are stored as salted PBKDF2-SHA256 hashes. Admins can change email/password in Settings > Account.

INSERT INTO users (id, email, name, password_hash, role) VALUES
  ('usr_iqam',   'iqam4000@gmail.com',         'Iqam',   'pbkdf2$100000$bsIP266wmJt19xFSj3ChWQ==$kx5rLE2sjqWMN1jdt8QtjRH9fiLOr0FyJsinII113uc=', 'admin'),
  ('usr_nabeel', 'nabeelnaushad007@gmail.com', 'Nabeel', 'pbkdf2$100000$y15GesXGAwoNisuNGQgYfw==$qWJyZJsvvQCHjtFBU9TziQogGnmeiNT2J5+piFmUfio=', 'admin');

-- Stripe payment link plans (assign them to clients from Accounts > Stripe links or a client's page)
INSERT INTO stripe_links (id, name, category, tier, amount, currency, interval, url, sort_order) VALUES
  ('sl_web_p1', 'Website Maintenance & Support P1', 'website_maintenance', 'P1', 2000, 'LKR', 'monthly', NULL, 1),
  ('sl_web_p2', 'Website Maintenance & Support P2', 'website_maintenance', 'P2', 2500, 'LKR', 'monthly', 'https://buy.stripe.com/28E3cogbVgxlaLb4Uv5AQ01', 2),
  ('sl_sys_p1', 'System Maintenance & Support P1',  'system_maintenance',  'P1', 2000, 'LKR', 'monthly', NULL, 3),
  ('sl_sys_p2', 'System Maintenance & Support P2',  'system_maintenance',  'P2', 3500, 'LKR', 'monthly', NULL, 4),
  ('sl_sys_p3', 'System Maintenance & Support P3',  'system_maintenance',  'P3', 5000, 'LKR', 'monthly', NULL, 5);

INSERT INTO settings (key, value) VALUES
  ('branding', '{"company_name":"Zenthoz Technologies","company_address":"Colombo, Sri Lanka","company_phone":"","company_email":"accounts@zenthoz.com","company_website":"www.zenthoz.com","company_registration":"","primary_color":"#66106f","header_image_url":"/brand/header.jpg","footer_image_url":"/brand/footer.jpg","logo_url":"/brand/logo.png","signature_image_url":"","signatory_name":"","signatory_title":"Director"}'),
  ('bank', '{"bank":"Hatton National Bank","account_name":"IQAM IFTHIKAR","account_number":"250020366662","branch":"Mount Lavinia","swift":""}'),
  ('invoice', '{"prefix":"ZT-INV","quote_prefix":"ZT-QUO","next_number":1,"default_due_days":7,"thank_you_note":"Thank you for your business!","terms":"Please make the payment by the due date. Kindly share the payment slip once transferred.","currency":"LKR"}'),
  ('email', '{"from_email":"accounts@zenthoz.com","from_name":"Zenthoz Technologies Accounts","reply_to":"accounts@zenthoz.com","bcc_self":true,"signature":"Best regards,\nAccounts Team\nZenthoz Technologies\nwww.zenthoz.com"}');

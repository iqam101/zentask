import type { EmailSettings } from './mailText';
export interface Client {
  id: string;
  client_name: string;
  designation?: string | null;
  business_name?: string | null;
  nature_of_business?: string | null;
  business_address?: string | null;
  initial_meeting_date?: string | null;
  phone_number?: string | null;
  phone_whatsapp?: string | null;
  email?: string | null;
  products_services?: string | null;
  company_description?: string | null;
  client_info_drive?: string | null;
  about?: string | null;
  website?: string | null;
  facebook?: string | null;
  instagram?: string | null;
  linkedin?: string | null;
  gmb?: string | null;
  tiktok?: string | null;
  youtube?: string | null;
  client_type: 'recurring' | 'one_time';
  client_status: 'active' | 'inactive';
  auto_emails?: number;
  logo_url?: string | null;
  email_to?: string | null;
  email_cc?: string | null;
  email_greeting?: string | null;
  created_at: string;
}

export interface Contract {
  id: string;
  client_id: string;
  contract_type: string;
  contract_date: string;
  contract_period_months: number;
  expiry_date?: string | null;
  contract_file_url?: string | null;
  payment_amount?: number | null;
  notes?: string | null;
  is_active: number;
  is_ongoing: number;
  billing_frequency: 'monthly' | 'quarterly' | 'yearly' | 'one_time';
  billing_start_date?: string | null;
  billing_day?: number | null;
  website_url?: string | null;
  reminder_date?: string | null;
  auto_bill?: number;
  auto_invoice?: number;
}

export interface Payment {
  id: string;
  contract_id: string;
  amount: number;
  amount_paid: number;
  due_date: string;
  paid_date?: string | null;
  payment_month?: string | null;
  status: 'pending' | 'partial' | 'paid' | 'overdue' | 'free';
  invoice_id?: string | null;
  notes?: string | null;
  is_free?: number;
  free_reason?: string | null;
  /** 1 = unpaid period before the contract's billing starts or after it ended; not counted as owed. */
  out_of_term?: number;
  contract_type?: string;
  client_id?: string;
  client_name?: string;
  business_name?: string | null;
  phone_whatsapp?: string | null;
  phone_number?: string | null;
  email?: string | null;
}

export interface LineItem {
  id: string;
  name: string;
  description?: string;
  quantity: number;
  unit_price: number;
  payment_id?: string | null;
  amount_paid?: number;
}

export interface Invoice {
  id: string;
  doc_type: 'invoice' | 'quotation';
  invoice_number: string | null;
  client_id: string | null;
  title: string;
  invoice_date: string;
  due_date: string | null;
  client_snapshot: Record<string, string | null | undefined>;
  line_items: LineItem[];
  subtotal: number;
  discount: number;
  tax_percent: number;
  total: number;
  amount_paid: number;
  currency: string;
  status: 'draft' | 'sent' | 'partial' | 'paid' | 'carried_forward' | 'void';
  payment_details: string | null;
  contact_details: string | null;
  thank_you_note: string | null;
  notes: string | null;
  stripe_link_url: string | null;
  parent_invoice_id: string | null;
  balance_invoice_id: string | null;
  show_director_signature: number;
  sent_at: string | null;
  c_client_name?: string;
  c_business_name?: string | null;
}

export interface InvoicePayment {
  id: string;
  invoice_id: string;
  amount: number;
  paid_date: string;
  method: string;
  reference?: string | null;
  note?: string | null;
  receipt_id?: string | null;
}

/** One amount received from a client and what it covered. */
export interface Receipt {
  id: string;
  amount: number;
  paid_date: string;
  method: string;
  reference: string | null;
  note: string | null;
  breakdown: import('./receive').ReceiptLine[];
}

export interface StripeLink {
  id: string;
  name: string;
  category: string;
  tier?: string | null;
  amount: number;
  currency: string;
  interval: string;
  url?: string | null;
  is_active: number;
  sort_order: number;
  notes?: string | null;
  assignment_id?: string;
  custom_url?: string | null;
}

export interface Branding {
  company_name?: string;
  company_address?: string;
  company_phone?: string;
  company_email?: string;
  company_website?: string;
  company_registration?: string;
  primary_color?: string;
  header_image_url?: string;
  footer_image_url?: string;
  logo_url?: string;
  signature_image_url?: string;
  signatory_name?: string;
  signatory_title?: string;
}

export interface Bank {
  bank?: string;
  account_name?: string;
  account_number?: string;
  branch?: string;
  swift?: string;
}

export interface InvoiceSettings {
  prefix?: string;
  quote_prefix?: string;
  next_number?: number;
  next_quote_number?: number;
  default_due_days?: number;
  thank_you_note?: string;
  terms?: string;
  currency?: string;
}

export type { EmailSettings } from './mailText';

export interface AppSettings {
  branding: Branding;
  bank: Bank;
  invoice: InvoiceSettings;
  email: EmailSettings;
  dashboard?: DashboardSettings;
}

export interface DashboardSettings {
  currencies?: string[]; // shown as "1 USD = … LKR"
  clocks?: string[]; // IANA time zones, e.g. Asia/Dubai
}

export const STRIPE_CATEGORIES = [
  { value: 'website_maintenance', label: 'Website Maintenance & Support' },
  { value: 'system_maintenance', label: 'System Maintenance & Support' },
  { value: 'social_media', label: 'Social Media Management' },
  { value: 'other', label: 'Other' },
];

import { forwardRef } from 'react';
import type { Bank, Branding, Invoice } from '@/lib/types';
import { fmtDate, num } from '@/lib/format';
import { lineTotal, totals } from '@/lib/invoice';

/** The printable invoice/quotation. Fixed A4 width (794px) so preview and PDF match. */
export const InvoiceDocument = forwardRef<HTMLDivElement, { invoice: Invoice; branding: Branding; bank?: Bank }>(({ invoice: inv, branding: b }, ref) => {
  const accent = b.primary_color || '#66106f';
  const c = inv.client_snapshot || {};
  const t = totals(inv.line_items, inv.discount, inv.tax_percent);
  const isQuote = inv.doc_type === 'quotation';
  const balance = Math.max(0, t.total - (inv.amount_paid || 0));
  const showPaidCol = !isQuote && inv.amount_paid > 0;
  const label: React.CSSProperties = { fontSize: 10.5, color: accent, textTransform: 'uppercase', letterSpacing: '.08em', fontWeight: 700, marginBottom: 4 };
  const cur = inv.currency || 'LKR';

  return (
    <div ref={ref} className="doc-page">
      {b.header_image_url ? (
        <img src={b.header_image_url} alt="" style={{ width: '100%', display: 'block' }} crossOrigin="anonymous" />
      ) : (
        <div style={{ height: 14, background: accent }} />
      )}

      <div style={{ padding: '26px 48px 20px', flex: 1, display: 'flex', flexDirection: 'column' }}>
        {/* Title + meta */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24, marginBottom: 22 }}>
          <div>
            <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: '.02em', color: accent, lineHeight: 1.1 }}>{isQuote ? 'QUOTATION' : 'INVOICE'}</div>
            {inv.title && !/^(invoice|quotation)$/i.test(inv.title) && <div style={{ marginTop: 4, fontSize: 13, color: '#5b5163' }}>{inv.title}</div>}
            {inv.parent_invoice_id && <div style={{ marginTop: 6, display: 'inline-block', fontSize: 10.5, fontWeight: 700, color: accent, background: '#f4e8f7', borderRadius: 4, padding: '2px 8px' }}>BALANCE INVOICE</div>}
          </div>
          <table style={{ width: 'auto', fontSize: 12.5 }}>
            <tbody>
              <tr><td style={{ padding: '2px 10px', color: '#8d8494' }}>{isQuote ? 'Quotation No' : 'Invoice No'}</td><td style={{ padding: '2px 0', fontWeight: 700, textAlign: 'right' }}>{inv.invoice_number}</td></tr>
              <tr><td style={{ padding: '2px 10px', color: '#8d8494' }}>Date</td><td style={{ padding: '2px 0', fontWeight: 600, textAlign: 'right' }}>{fmtDate(inv.invoice_date, 'long')}</td></tr>
              {inv.due_date && (
                <tr><td style={{ padding: '2px 10px', color: '#8d8494' }}>{isQuote ? 'Valid until' : 'Due date'}</td><td style={{ padding: '2px 0', fontWeight: 600, textAlign: 'right' }}>{fmtDate(inv.due_date, 'long')}</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {/* From / Bill to */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 28, marginBottom: 22, padding: '14px 16px', background: '#faf7fb', borderRadius: 8 }}>
          <div>
            <div style={label}>From</div>
            <div style={{ fontWeight: 700 }}>{b.company_name}</div>
            {b.company_address && <div style={{ whiteSpace: 'pre-line', color: '#5b5163' }}>{b.company_address}</div>}
            {b.company_phone && <div style={{ color: '#5b5163' }}>{b.company_phone}</div>}
            {b.company_email && <div style={{ color: '#5b5163' }}>{b.company_email}</div>}
            {b.company_website && <div style={{ color: '#5b5163' }}>{b.company_website}</div>}
            {b.company_registration && <div style={{ color: '#5b5163' }}>Reg. No: {b.company_registration}</div>}
          </div>
          <div>
            <div style={label}>{isQuote ? 'Prepared for' : 'Bill to'}</div>
            <div style={{ fontWeight: 700 }}>{c.business_name || c.client_name}</div>
            {c.business_name && c.client_name && <div style={{ color: '#5b5163' }}>Attn: {c.client_name}</div>}
            {c.business_address && <div style={{ whiteSpace: 'pre-line', color: '#5b5163' }}>{c.business_address}</div>}
            {c.phone_number && <div style={{ color: '#5b5163' }}>{c.phone_number}</div>}
            {c.email && <div style={{ color: '#5b5163' }}>{c.email}</div>}
          </div>
        </div>

        {/* Items */}
        <table style={{ marginBottom: 14 }}>
          <thead>
            <tr style={{ background: accent, color: '#fff' }}>
              <th style={{ width: 28 }}>#</th>
              <th>Description</th>
              <th style={{ textAlign: 'center', width: 50 }}>Qty</th>
              <th style={{ textAlign: 'right', width: 110 }}>Rate</th>
              <th style={{ textAlign: 'right', width: 120 }}>Amount ({cur})</th>
              {showPaidCol && <th style={{ textAlign: 'right', width: 100 }}>Paid</th>}
            </tr>
          </thead>
          <tbody>
            {inv.line_items.map((li, i) => (
              <tr key={li.id} style={{ borderBottom: '1px solid #efe9f2' }}>
                <td style={{ color: '#8d8494' }}>{i + 1}</td>
                <td>
                  <div style={{ fontWeight: 600 }}>{li.name}</div>
                  {li.description && li.description !== li.name && <div style={{ color: '#5b5163', fontSize: 12, whiteSpace: 'pre-line' }}>{li.description}</div>}
                </td>
                <td style={{ textAlign: 'center' }}>{num(li.quantity)}</td>
                <td style={{ textAlign: 'right' }}>{num(li.unit_price)}</td>
                <td style={{ textAlign: 'right', fontWeight: 600 }}>{num(lineTotal(li))}</td>
                {showPaidCol && <td style={{ textAlign: 'right', color: '#047857' }}>{li.amount_paid ? num(li.amount_paid) : '—'}</td>}
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 20 }}>
          <table style={{ width: 300, fontSize: 13 }}>
            <tbody>
              <tr><td style={{ padding: '4px 10px', color: '#5b5163' }}>Subtotal</td><td style={{ padding: '4px 10px', textAlign: 'right' }}>{num(t.subtotal)}</td></tr>
              {inv.discount > 0 && <tr><td style={{ padding: '4px 10px', color: '#5b5163' }}>Discount</td><td style={{ padding: '4px 10px', textAlign: 'right' }}>− {num(inv.discount)}</td></tr>}
              {inv.tax_percent > 0 && <tr><td style={{ padding: '4px 10px', color: '#5b5163' }}>Tax ({inv.tax_percent}%)</td><td style={{ padding: '4px 10px', textAlign: 'right' }}>{num(t.tax)}</td></tr>}
              <tr style={{ borderTop: '2px solid ' + accent }}><td style={{ padding: '6px 10px', fontWeight: 700 }}>Total</td><td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 700 }}>{cur} {num(t.total)}</td></tr>
              {!isQuote && inv.amount_paid > 0 && (
                <tr><td style={{ padding: '4px 10px', color: '#047857' }}>Amount paid</td><td style={{ padding: '4px 10px', textAlign: 'right', color: '#047857' }}>− {num(inv.amount_paid)}</td></tr>
              )}
              {!isQuote && (
                <tr>
                  <td colSpan={2} style={{ padding: 0 }}>
                    <div style={{ marginTop: 6, display: 'flex', justifyContent: 'space-between', background: balance > 0 ? accent : '#047857', color: '#fff', borderRadius: 6, padding: '8px 10px', fontWeight: 700 }}>
                      <span>{balance > 0 ? 'Balance due' : 'Paid in full'}</span>
                      <span>{cur} {num(balance)}</span>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Payment + notes */}
        <div style={{ display: 'grid', gridTemplateColumns: inv.payment_details && !isQuote ? '1fr 1fr' : '1fr', gap: 24, fontSize: 12 }}>
          {inv.payment_details && !isQuote && (
            <div>
              <div style={label}>Payment details</div>
              <div style={{ whiteSpace: 'pre-line', lineHeight: 1.6 }}>{inv.payment_details}</div>
              {inv.stripe_link_url && (
                <div style={{ marginTop: 8 }}>
                  <span style={{ fontWeight: 700 }}>Pay online by card: </span>
                  <a href={inv.stripe_link_url} style={{ color: accent, wordBreak: 'break-all' }}>{inv.stripe_link_url}</a>
                </div>
              )}
            </div>
          )}
          {inv.notes && (
            <div>
              <div style={label}>{isQuote ? 'Terms & notes' : 'Notes'}</div>
              <div style={{ whiteSpace: 'pre-line', color: '#5b5163', lineHeight: 1.55 }}>{inv.notes}</div>
            </div>
          )}
        </div>

        <div style={{ flex: 1 }} />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 28, gap: 24 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: accent }}>{inv.thank_you_note}</div>
          {!!inv.show_director_signature && (
            <div style={{ textAlign: 'center', minWidth: 180 }}>
              {b.signature_image_url ? <img src={b.signature_image_url} alt="" style={{ height: 48, margin: '0 auto' }} crossOrigin="anonymous" /> : <div style={{ height: 48 }} />}
              <div style={{ borderTop: '1px solid #b8aebf', paddingTop: 4, fontSize: 11.5 }}>
                <div style={{ fontWeight: 600 }}>{b.signatory_name || 'Authorised signature'}</div>
                {b.signatory_title && <div style={{ color: '#8d8494' }}>{b.signatory_title}, {b.company_name}</div>}
              </div>
            </div>
          )}
        </div>
      </div>

      {b.footer_image_url ? (
        <img src={b.footer_image_url} alt="" style={{ width: '100%', display: 'block' }} crossOrigin="anonymous" />
      ) : (
        <div style={{ height: 10, background: accent }} />
      )}
    </div>
  );
});
InvoiceDocument.displayName = 'InvoiceDocument';

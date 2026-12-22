export const money = (n: number | null | undefined, currency = 'LKR') =>
  `${currency} ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export const num = (n: number | null | undefined) =>
  Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

const asDate = (d: string) => new Date(d.length <= 10 ? `${d}T12:00:00` : d);

export const fmtDate = (d?: string | null, style: 'short' | 'long' | 'day' = 'short') => {
  if (!d) return '';
  const date = asDate(d);
  if (isNaN(date.getTime())) return d;
  if (style === 'long') return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
  if (style === 'day') return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const fmtMonth = (d?: string | null) => (d ? asDate(d.slice(0, 7) + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : '');

export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const addDaysISO = (days: number, from = todayISO()) => {
  const d = asDate(from);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export const shiftMonth = (key: string, delta: number) => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return monthKey(d);
};

export const daysUntil = (d: string) => Math.round((asDate(d).getTime() - asDate(todayISO()).getTime()) / 86400000);

/** How late a payment is, in plain words: "due today", "8 days late", "3 months late". */
export const lateLabel = (due: string) => {
  const d = -daysUntil(due);
  if (d <= 0) return d === 0 ? 'due today' : `in ${-d} day${d === -1 ? '' : 's'}`;
  if (d < 31) return `${d} day${d === 1 ? '' : 's'} late`;
  const [y, m, day] = due.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = todayISO().split('-').map(Number);
  const months = Math.max(1, (ty - y) * 12 + tm - m - (td < day ? 1 : 0));
  return `${months} month${months === 1 ? '' : 's'} late`;
};

export const clientLabel = (c: { business_name?: string | null; client_name?: string | null } | null | undefined) =>
  c ? c.business_name || c.client_name || 'Client' : 'Client';

export const waNumber = (phone?: string | null) => {
  let digits = (phone || '').replace(/\D/g, '');
  if (digits.startsWith('0') && digits.length === 10) digits = '94' + digits.slice(1); // Sri Lankan local → intl
  return digits;
};

export const rid = () => Math.random().toString(36).slice(2, 10);

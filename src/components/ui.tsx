import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type PointerEvent as RPointerEvent, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { X, Check, Loader2, CheckCircle2, AlertCircle, Inbox } from 'lucide-react';
import { EASE, animate, calmMotion } from '@/lib/motion';

export const cx = (...c: (string | number | false | null | undefined)[]) => c.filter((x) => typeof x === 'string' && x).join(' ');

// ───────────── Buttons ─────────────
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
const variants: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 active:bg-brand-900 shadow-raised',
  secondary: 'bg-white text-ink border border-[#e2dce7] hover:bg-brand-50',
  ghost: 'text-ink-soft hover:bg-brand-50 hover:text-ink',
  danger: 'bg-white text-red-600 border border-red-200 hover:bg-red-50',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-raised',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'icon'; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap select-none',
        // Taller on phones, compact with a mouse
        size === 'sm' && 'h-10 px-3 text-[13px] md:h-8 md:px-2.5 md:text-xs',
        size === 'md' && 'h-11 px-4 text-sm md:h-10 md:px-3.5',
        size === 'icon' && 'h-11 w-11 text-sm md:h-9 md:w-9',
        variants[variant],
        className,
      )}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

// ───────────── Form controls ─────────────
export function Field({ label, hint, children, className }: { label?: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="label">{label}</span>}
      {children}
      {hint && <span className="mt-1 block text-[11px] text-ink-faint">{hint}</span>}
    </label>
  );
}

/** Accept amounts as people copy them: "LKR 17,000", "Rs. 1,500/=" or "17 000". */
function pasteAmount(e: ClipboardEvent<HTMLInputElement>) {
  const raw = e.clipboardData.getData('text');
  const n = raw.replace(/lkr|rs\.?|usd|[$£€]|\/[=-]?/gi, '').replace(/[\s,]/g, '');
  if (n === raw || !/^-?\d*\.?\d+$/.test(n)) return;
  e.preventDefault();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(e.currentTarget, n);
  e.currentTarget.dispatchEvent(new Event('input', { bubbles: true }));
}

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => (
  // Scrolling the page over a number box must not change the number
  <input {...(p.type === 'number' ? { inputMode: 'decimal' as const, onPaste: pasteAmount, onWheel: (e: React.WheelEvent<HTMLInputElement>) => e.currentTarget.blur() } : {})} {...p} className={cx('input', p.className)} />
);
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={cx('input', p.className)} />;
export const Select = ({ options, placeholder, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[]; placeholder?: string }) => (
  <select {...p} className={cx('input pr-8', p.className)}>
    {placeholder !== undefined && <option value="">{placeholder}</option>}
    {options.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
);

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <label className="inline-flex items-center gap-2 cursor-pointer select-none text-sm">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        style={{ width: 36, height: 20, minWidth: 36 }}
        className={cx('hit inline-block shrink-0 rounded-full p-0 transition-colors', checked ? 'bg-brand-700' : 'bg-gray-300')}
      >
        <span
          style={{ position: 'absolute', top: 2, left: 2, width: 16, height: 16, transform: checked ? 'translateX(16px)' : 'none' }}
          className="rounded-full bg-white shadow transition-transform duration-200 ease-spring"
        />
      </button>
      {label}
    </label>
  );
}

/** Tick box used for tasks, steps and selections. Ticking pops; page loads don't. */
export function CheckBox({ checked, onChange, label, tone = 'green', small, className }: { checked: boolean; onChange: () => void; label: string; tone?: 'green' | 'brand'; small?: boolean; className?: string }) {
  const [ticked, setTicked] = useState(false);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); setTicked(!checked); onChange(); }}
      className={cx('hit shrink-0 rounded-md', className)}
    >
      <CheckMark checked={checked} fresh={ticked && checked} tone={tone} small={small} />
    </button>
  );
}

export function CheckMark({ checked, fresh, tone = 'green', small }: { checked: boolean; fresh?: boolean; tone?: 'green' | 'brand'; small?: boolean }) {
  return (
    <span className={cx('relative flex items-center justify-center rounded-md', small ? 'h-4 w-4 border' : 'h-5 w-5 border-2', checked ? (tone === 'green' ? 'border-emerald-600 bg-emerald-600 text-emerald-600' : 'border-brand-700 bg-brand-700 text-brand-700') : 'border-[#cfc4d6] bg-white', fresh && 'pop ring-burst')}>
      {checked && <Check className={cx('text-white', small ? 'h-3 w-3' : 'h-3.5 w-3.5', fresh && 'draw')} strokeWidth={3} />}
    </span>
  );
}

// ───────────── Layout bits ─────────────
export const Card = ({ className, children }: { className?: string; children: ReactNode }) => <div className={cx('card', className)}>{children}</div>;

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-ink">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold text-ink">{children}</h2>
      {action}
    </div>
  );
}

const tones = {
  gray: 'bg-gray-100 text-gray-700',
  brand: 'bg-brand-100 text-brand-800',
  green: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
  red: 'bg-red-500 text-white',
  blue: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200',
};
export type Tone = keyof typeof tones;
export const Badge = ({ tone = 'gray', children, className }: { tone?: Tone; children: ReactNode; className?: string }) => (
  <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap', tones[tone], className)}>{children}</span>
);

export const STATUS_TONE: Record<string, Tone> = {
  paid: 'green',
  partial: 'amber',
  pending: 'blue',
  overdue: 'red',
  free: 'gray',
  draft: 'gray',
  sent: 'blue',
  carried_forward: 'brand',
  void: 'gray',
  active: 'green',
  inactive: 'gray',
};
export const statusLabel = (s: string) => (s === 'carried_forward' ? 'Balance moved' : s.charAt(0).toUpperCase() + s.slice(1).replace('_', ' '));
export const StatusBadge = ({ status }: { status: string }) => <Badge tone={STATUS_TONE[status] ?? 'gray'}>{statusLabel(status)}</Badge>;

export function Stat({ label, value, tone, sub }: { label: string; value: ReactNode; tone?: 'pos' | 'neg' | 'brand'; sub?: ReactNode }) {
  return (
    <div className="card p-3 md:p-4">
      <p className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">{label}</p>
      <p className={cx('mt-1 text-lg md:text-xl font-semibold tabular', tone === 'pos' && 'text-emerald-700', tone === 'neg' && 'text-red-600', tone === 'brand' && 'text-brand-700')}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-ink-faint">{sub}</p>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center py-10 text-center">
      <Inbox className="h-8 w-8 text-brand-300" />
      <p className="mt-2 text-sm font-medium text-ink">{title}</p>
      {children && <div className="mt-1 text-sm text-ink-soft">{children}</div>}
    </div>
  );
}

/** With no label: grey shapes where the content will be. With a label: a spinner, for small or special areas. */
export const Spinner = ({ label }: { label?: string }) =>
  label ? (
    <div role="status" className="late flex items-center justify-center gap-2 py-12 text-sm text-ink-soft">
      <Loader2 className="h-4 w-4 animate-spin" /> {label}
    </div>
  ) : (
    <div role="status" aria-label="Loading" className="late space-y-3 py-1">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="card flex items-center gap-3 p-4" style={{ opacity: 1 - i * 0.2 }}>
          <div className="skeleton h-10 w-10 shrink-0" />
          <div className="flex-1 space-y-2"><div className="skeleton h-3.5 w-2/5" /><div className="skeleton h-3 w-3/5" /></div>
          <div className="skeleton hidden h-6 w-20 sm:block" />
        </div>
      ))}
    </div>
  );

export function Tabs<T extends string>({ tabs, value, onChange, className, full }: { tabs: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; className?: string; /** Stretch across the page, for a page's main tabs. */ full?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);
  const [slides, setSlides] = useState(false);
  // The white pill sits under the open tab and slides to the next one
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      const on = el.querySelector<HTMLElement>('[aria-selected="true"]');
      const next = on ? { x: on.offsetLeft, w: on.offsetWidth } : null;
      setPill((p) => (p?.x === next?.x && p?.w === next?.w ? p : next));
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    el.querySelectorAll('button').forEach((b) => ro.observe(b));
    return () => ro.disconnect();
  }, [value, tabs.length]);
  useEffect(() => {
    // Keep the open tab in view on phones, without moving the page itself
    const el = box.current;
    const on = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    const scroller = el?.parentElement;
    if (on && scroller && scroller.scrollWidth > scroller.clientWidth) scroller.scrollTo({ left: on.offsetLeft - (scroller.clientWidth - on.offsetWidth) / 2, behavior: slides && !calmMotion() ? 'smooth' : 'auto' });
    const t = setTimeout(() => setSlides(true), 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = (tabs.findIndex((t) => t.value === value) + step + tabs.length) % tabs.length;
    onChange(tabs[i].value);
    box.current?.querySelectorAll<HTMLElement>('[role=tab]')[i]?.focus();
  };
  return (
    <div className={cx('scroll-x tab-scroll -mx-4 px-4 md:mx-0 md:px-0', className)}>
      <div ref={box} role="tablist" onKeyDown={onKey} className={cx('relative isolate gap-1 rounded-lg bg-[#efecf1] p-1', full ? 'flex min-w-max' : 'inline-flex')}>
        {pill && <span aria-hidden className={cx('absolute inset-y-1 left-0 -z-10 rounded-md bg-white shadow-sm', slides && 'transition-all duration-300 ease-spring')} style={{ width: pill.w, transform: `translateX(${pill.x}px)` }} />}
        {tabs.map((t) => (
          <button
            key={t.value}
            role="tab"
            aria-selected={value === t.value}
            tabIndex={value === t.value ? 0 : -1}
            onClick={() => onChange(t.value)}
            className={cx(
              'min-h-[40px] rounded-md px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors md:min-h-0 md:px-3',
              full && 'flex-1',
              value === t.value ? 'text-ink' : 'text-ink-soft hover:text-ink',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ───────────── Modal (bottom sheet on phones) ─────────────
const openDialogs: HTMLElement[] = []; // the last one is on top
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

/** Most screens stop rendering a dialog the moment it closes, so a lifeless copy plays the way out. */
function playExit(root: HTMLElement, scrolled: number) {
  if (calmMotion()) return;
  const ghost = root.cloneNode(true) as HTMLElement;
  ghost.querySelectorAll('iframe, video, audio, script').forEach((x) => x.remove());
  ghost.querySelectorAll('[id], [name]').forEach((x) => { x.removeAttribute('id'); x.removeAttribute('name'); });
  ghost.querySelectorAll('.fade-in, .dialog-in').forEach((x) => x.classList.remove('fade-in', 'dialog-in'));
  ghost.setAttribute('aria-hidden', 'true');
  ghost.setAttribute('inert', '');
  ghost.style.cssText += ';pointer-events:none;z-index:49';
  document.body.appendChild(ghost);
  const [shade, panel] = Array.from(ghost.children) as HTMLElement[];
  const body = panel?.querySelector('[data-dialog-body]');
  if (body) body.scrollTop = scrolled;
  const phone = window.innerWidth < 640;
  animate(shade, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
  animate(panel, phone ? [{ transform: panel.style.transform || 'none' }, { transform: 'translateY(100%)' }] : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(6px) scale(.97)' }], { duration: phone ? 240 : 140, easing: phone ? EASE.sheet : EASE.in, fill: 'forwards' });
  setTimeout(() => ghost.remove(), 260);
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && openDialogs[openDialogs.length - 1] === root.current && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  const root = useRef<HTMLDivElement>(null);
  // Read while rendering: by the time effects run, an autofocus field already has the focus
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) opener.current = document.activeElement as HTMLElement | null;
  wasOpen.current = open;
  const panel = useRef<HTMLDivElement>(null);
  const scrolled = useRef(0);
  const drag = useRef<{ y: number; t: number } | null>(null);
  useLayoutEffect(() => {
    const el = root.current;
    const box = panel.current;
    if (!open || !el || !box) return;
    scrolled.current = 0;
    openDialogs.push(el);
    if (!box.contains(document.activeElement)) box.focus({ preventScroll: true });
    return () => {
      openDialogs.splice(openDialogs.indexOf(el), 1);
      playExit(el, scrolled.current);
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, [open]);

  const trapTab = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !panel.current?.contains(e.target as Node)) return;
    const all = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.offsetParent);
    const first = all[0];
    const last = all[all.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  };

  // Phones: pull the top of the sheet down to close it
  const dragStart = (e: RPointerEvent<HTMLDivElement>) => {
    if (window.innerWidth >= 640 || (e.target as Element).closest('button, a, input')) return;
    drag.current = { y: e.clientY, t: e.timeStamp };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (panel.current) panel.current.style.transition = 'none';
  };
  const dragMove = (e: RPointerEvent) => {
    if (!drag.current || !panel.current) return;
    const dy = e.clientY - drag.current.y;
    panel.current.style.transform = `translateY(${dy > 0 ? dy : dy / 8}px)`; // pulling up resists
  };
  const dragEnd = (e: RPointerEvent) => {
    const d = drag.current;
    const el = panel.current;
    drag.current = null;
    if (!d || !el) return;
    const dy = e.clientY - d.y;
    if (e.type === 'pointerup' && (dy > el.offsetHeight / 4 || (dy > 24 && dy / (e.timeStamp - d.t) > 0.4))) return onClose();
    el.style.transition = `transform 260ms ${EASE.spring}`;
    el.style.transform = '';
  };

  if (!open) return null;
  return createPortal(
    <div ref={root} onKeyDown={trapTab} className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="fade-in absolute inset-0 bg-[#1d1624]/40 backdrop-blur-[1px]" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
        className={cx(
          'dialog-in relative flex outline-none max-h-[92dvh] w-full flex-col bg-white shadow-xl rounded-t-2xl sm:rounded-2xl',
          size === 'sm' && 'sm:max-w-md',
          size === 'md' && 'sm:max-w-lg',
          size === 'lg' && 'sm:max-w-2xl',
          size === 'xl' && 'sm:max-w-5xl',
        )}
      >
        <div onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd} className="relative flex touch-none select-none items-center justify-between gap-3 border-b border-[#efecf1] px-4 pb-2 pt-4 sm:touch-auto sm:py-2.5">
          <span aria-hidden className="absolute left-1/2 top-1.5 h-1 w-9 -translate-x-1/2 rounded-full bg-[#d9d2de] sm:hidden" />
          <h3 className="text-base font-semibold text-ink">{title}</h3>
          <button onClick={onClose} className="-mr-2 rounded-lg p-3 text-ink-faint transition-colors hover:bg-brand-50 hover:text-ink sm:p-2" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div data-dialog-body onScroll={(e) => { if (e.target === e.currentTarget) scrolled.current = e.currentTarget.scrollTop; }} className={cx('flex-1 overflow-y-auto overscroll-contain px-4 py-4', !footer && 'pb-[max(1rem,env(safe-area-inset-bottom))]')}>{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-[#efecf1] px-4 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ───────────── Toasts ─────────────
type ToastMsg = { id: number; text: string; tone: 'ok' | 'err'; leaving?: boolean };
const ToastCtx = createContext<(text: string, tone?: 'ok' | 'err') => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastMsg[]>([]);
  const leave = useCallback((id: number) => {
    setItems((x) => x.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 180);
  }, []);
  const push = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x.slice(-2), { id, text, tone }]); // three at most
    setTimeout(() => leave(id), tone === 'err' ? 6000 : 3000);
  }, [leave]);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 md:bottom-6 z-[60] flex flex-col items-center gap-2 px-4">
        {items.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'err' ? 'alert' : 'status'}
            onClick={() => leave(t.id)}
            className={cx(
              t.leaving ? 'toast-out' : 'toast-in',
              'pointer-events-auto cursor-pointer flex max-w-md items-start gap-2 rounded-xl px-4 py-2.5 text-sm shadow-lg',
              t.tone === 'ok' ? 'bg-ink text-white' : 'bg-red-600 text-white',
            )}
          >
            {t.tone === 'ok' ? <CheckCircle2 className="pop mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
      <AskHost />
    </ToastCtx.Provider>
  );
}

/** Run an async action with a toast for errors (and optional success). */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
      setBusy(true);
      try {
        const r = await fn();
        if (success) toast(success);
        return r;
      } catch (e) {
        toast((e as Error).message, 'err');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return { busy, run };
}

// ───────────── "Are you sure?" ─────────────
type Question = { title: string; body: string; verb: string; done: (yes: boolean) => void };
let showQuestion: (q: Question) => void = () => {};

/** Ask before something hard to undo. The first word becomes the button: "Remove this key? It …" → Remove. */
export function ask(text: string, verb = text.split(' ')[0]): Promise<boolean> {
  const end = text.indexOf('?') + 1 || text.length;
  return new Promise((done) => showQuestion({ title: text.slice(0, end), body: text.slice(end).trim(), verb, done }));
}
export const confirmDelete = (what = 'this item') => ask(`Delete ${what}? This can't be undone.`);

function AskHost() {
  const [q, setQ] = useState<Question | null>(null);
  showQuestion = (next) => { q?.done(false); setQ(next); };
  const answer = (yes: boolean) => { q?.done(yes); setQ(null); };
  return (
    <Modal
      open={!!q}
      onClose={() => answer(false)}
      size="sm"
      title={q?.verb ?? ''}
      footer={
        <>
          <Button variant="secondary" className="flex-1 sm:flex-none" onClick={() => answer(false)}>Cancel</Button>
          <Button className="flex-1 !bg-red-600 hover:!bg-red-700 sm:flex-none" onClick={() => answer(true)}>{q?.verb}</Button>
        </>
      }
    >
      <p className="break-words font-medium">{q?.title}</p>
      {q?.body && <p className="mt-1 text-sm text-ink-soft">{q.body}</p>}
    </Modal>
  );
}

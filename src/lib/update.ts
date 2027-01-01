/** A phone app or an open tab can keep a page for days. When it comes back to the front, load the new release. */
const file = (html: string) => /\/assets\/index-[\w-]+\.js/.exec(html)?.[0];
const mine = file(document.querySelector<HTMLScriptElement>('script[type=module][src]')?.src ?? '');
let checked = 0;
let typedOn = '';

async function check() {
  if (!mine || document.visibilityState === 'hidden' || Date.now() - checked < 60_000) return;
  checked = Date.now();
  // The page itself is a static file, so this costs no database use
  const live = await fetch('/', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then(file, () => undefined);
  if (!live || live === mine) return;
  // Never throw away something half typed or an open window; the next return tries again
  if (typedOn === location.pathname || document.querySelector('[role=dialog]')) { checked = 0; return; }
  location.reload();
}

export function keepFresh() {
  document.addEventListener('input', () => { typedOn = location.pathname; }, true);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('zen:resume', check);
}

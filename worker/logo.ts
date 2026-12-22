// Finds the logo a website uses for itself. Returns the picture; the app shrinks it and saves it on the client.
import { HttpError } from './env';

const MAX = 1_500_000;
function publicUrl(v: string, base?: string) {
  let u: URL;
  try {
    u = new URL(v, base);
  } catch {
    throw new HttpError(400, 'Enter the website address, e.g. https://example.com');
  }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || /^[\d.]+$|:|\.(local|internal)$/i.test(u.hostname)) throw new HttpError(400, 'That is not a public website address');
  return u;
}
const get = (u: URL) => fetch(u, { signal: AbortSignal.timeout(15_000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ZenTask/2.0)', Accept: 'text/html,image/*;q=0.9,*/*;q=0.5' } });

export async function logoFromSite(site: string) {
  const url = publicUrl(/^https?:\/\//i.test(site.trim()) ? site.trim() : `https://${site.trim()}`);
  let page: Response;
  try {
    page = await get(url);
  } catch {
    throw new HttpError(502, `${url.hostname} did not answer. Check the address, or upload the logo instead.`);
  }
  if (!page.ok) throw new HttpError(502, `${url.hostname} answered with an error (${page.status}). Upload the logo instead.`);
  const found: { href: string; score: number }[] = [];
  const base = page.url || url.toString();
  await new HTMLRewriter()
    .on('link[rel][href]', {
      element(e) {
        const rel = e.getAttribute('rel')!.toLowerCase();
        const size = parseInt(e.getAttribute('sizes') ?? '') || 0;
        if (rel.includes('apple-touch-icon')) found.push({ href: e.getAttribute('href')!, score: 1000 + size });
        else if (rel.split(/\s+/).includes('icon')) found.push({ href: e.getAttribute('href')!, score: size >= 96 ? 900 + size / 10 : 100 + size });
      },
    })
    .on('img[src]', {
      element(e) {
        const src = e.getAttribute('src')!;
        if (/logo/i.test(`${src} ${e.getAttribute('alt') ?? ''} ${e.getAttribute('class') ?? ''}`) && !src.startsWith('data:')) found.push({ href: src, score: 500 - found.length });
      },
    })
    .transform(page)
    .arrayBuffer();
  found.push({ href: '/favicon.ico', score: 0 });
  for (const f of found.sort((a, b) => b.score - a.score).slice(0, 6)) {
    try {
      const res = await get(publicUrl(f.href, base));
      const type = (res.headers.get('content-type') ?? '').split(';')[0];
      if (!res.ok || !type.startsWith('image/') || Number(res.headers.get('content-length') ?? 0) > MAX) continue;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!bytes.length || bytes.length > MAX) continue;
      return { image: `data:${type};base64,${Buffer.from(bytes).toString('base64')}` };
    } catch {
      /* try the next one */
    }
  }
  throw new HttpError(404, `No logo found on ${url.hostname}. Upload it instead.`);
}

/** Only our own files or a small picture may be stored as a logo. */
export function checkLogo(v: unknown) {
  if (v === null || v === undefined || v === '') return;
  if (typeof v !== 'string' || v.length > 90_000 || !/^(\/clients\/[\w-]+\.(png|jpg|webp)|data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+)$/.test(v)) throw new HttpError(400, 'That logo cannot be used. Try a PNG or JPG.');
}

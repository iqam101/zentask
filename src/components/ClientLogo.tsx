import { useRef, useState } from 'react';
import { Globe, Trash2, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, cx, useAction } from './ui';

/** The client's logo, or the first letter of their name. */
export function ClientLogo({ url, name, active = true, className = 'h-10 w-10' }: { url?: string | null; name: string; active?: boolean; className?: string }) {
  const [broken, setBroken] = useState('');
  if (url && broken !== url)
    return <img src={url} alt="" onError={() => setBroken(url)} className={cx('shrink-0 rounded-full border border-[#e6e1e9] bg-white object-contain p-0.5', !active && 'opacity-60 grayscale', className)} />;
  return <div className={cx('flex shrink-0 items-center justify-center rounded-full font-semibold', active ? 'bg-brand-700/10 text-brand-700' : 'bg-gray-200 text-gray-500', className)}>{name.slice(0, 1).toUpperCase()}</div>;
}

/** Shrinks any picture to a small square-fitting logo, so it takes almost no room in the database. */
async function shrink(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode().catch(() => { throw new Error('That picture could not be read. Try a PNG or JPG.'); });
  const w = img.naturalWidth || 160, h = img.naturalHeight || 160;
  const k = Math.min(1, 160 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', 0.9);
}

export function LogoField({ value, website, name, onChange }: { value?: string | null; website?: string | null; name: string; onChange: (v: string | null) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const { busy, run } = useAction();
  const upload = (f?: File) =>
    f && run(async () => {
      const url = URL.createObjectURL(f);
      try {
        onChange(await shrink(url));
      } finally {
        URL.revokeObjectURL(url);
      }
    });
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <ClientLogo url={value} name={name || '?'} className="h-16 w-16 text-xl" />
      <div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" loading={busy} disabled={!website?.trim()} icon={<Globe className="h-3.5 w-3.5" />} onClick={() => run(async () => onChange(await shrink((await api<{ image: string }>('/logo-from-site', { body: { url: website } })).image)), 'Logo found. Save to keep it')}>Get logo from website</Button>
          <Button size="sm" variant="secondary" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => file.current?.click()}>Upload</Button>
          {value && <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => onChange(null)}>Remove</Button>}
        </div>
        {!website?.trim() && <p className="mt-1 text-xs text-ink-faint">Fill in the Website below to take the logo from there.</p>}
      </div>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}

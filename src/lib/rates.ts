import { useEffect, useState } from 'react';

const CACHE_KEY = 'zt_live_rates';
const TTL = 60 * 60 * 1000; // 1 hour, as in V1

/**
 * Live exchange rates in LKR (same free source as V1, no key needed).
 * Returns how many LKR one unit of each currency is worth, e.g. rates.USD = 300.5.
 */
export function useLiveRates(currencies: string[]) {
  const [rates, setRates] = useState<Record<string, number>>({});
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = currencies.join(',');

  useEffect(() => {
    let cancelled = false;
    const pick = (all: Record<string, number>) => Object.fromEntries(currencies.filter((c) => all[c]).map((c) => [c, all[c]]));

    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null') as { rates: Record<string, number>; at: number } | null;
      if (cached && Date.now() - cached.at < TTL) {
        setRates(pick(cached.rates));
        setUpdatedAt(cached.at);
        return;
      }
    } catch {
      /* ignore a bad cache */
    }

    setLoading(true);
    setError(null);
    fetch('https://open.er-api.com/v6/latest/USD')
      .then((r) => (r.ok ? (r.json() as Promise<{ rates?: Record<string, number> }>) : Promise.reject(new Error('Rate service unavailable'))))
      .then((data: { rates?: Record<string, number> }) => {
        const usd = data.rates ?? {};
        const lkr = usd.LKR;
        if (!lkr) throw new Error('No LKR rate');
        const all: Record<string, number> = { LKR: 1, USD: lkr };
        for (const [c, v] of Object.entries(usd)) if (c !== 'USD' && v) all[c] = lkr / v;
        const at = Date.now();
        localStorage.setItem(CACHE_KEY, JSON.stringify({ rates: all, at }));
        if (!cancelled) {
          setRates(pick(all));
          setUpdatedAt(at);
        }
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { rates, updatedAt, loading, error };
}

export const CURRENCY_FLAGS: Record<string, string> = {
  USD: '🇺🇸', GBP: '🇬🇧', EUR: '🇪🇺', AED: '🇦🇪', INR: '🇮🇳', AUD: '🇦🇺', CAD: '🇨🇦', JPY: '🇯🇵', SGD: '🇸🇬', SAR: '🇸🇦', QAR: '🇶🇦',
};

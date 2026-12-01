import { useEffect, useState } from 'react';
import { api } from './api';
import type { AppSettings, Bank } from './types';

let cache: AppSettings | null = null;
let inflight: Promise<AppSettings> | null = null;
const listeners = new Set<(s: AppSettings) => void>();

export function loadSettings(force = false) {
  if (cache && !force) return Promise.resolve(cache);
  if (!inflight || force) {
    inflight = api<AppSettings>('/settings').then((s) => {
      cache = { ...s, branding: s.branding ?? {}, bank: s.bank ?? {}, invoice: s.invoice ?? {}, email: s.email ?? {} };
      listeners.forEach((l) => l(cache!));
      return cache;
    });
  }
  return inflight;
}

export function useSettings() {
  const [s, setS] = useState<AppSettings | null>(cache);
  useEffect(() => {
    listeners.add(setS);
    loadSettings().then(setS).catch(() => {});
    return () => {
      listeners.delete(setS);
    };
  }, []);
  return s;
}

export async function saveSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
  await api(`/settings/${key}`, { method: 'PUT', body: value });
  await loadSettings(true);
}

export const bankText = (b: Bank) =>
  [
    b.bank && `Bank: ${b.bank}`,
    b.account_name && `Account Name: ${b.account_name}`,
    b.account_number && `Account Number: ${b.account_number}`,
    b.branch && `Branch: ${b.branch}`,
    b.swift && `SWIFT: ${b.swift}`,
  ]
    .filter(Boolean)
    .join('\n');

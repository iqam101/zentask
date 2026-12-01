import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, setUnauthorizedHandler } from './api';

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
}

interface AuthState {
  user: User | null;
  crmUrl: string;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u: User) => void;
}

const Ctx = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(Ctx);

export const DEFAULT_CRM_URL = 'https://zenthoz-crm.zenthoztechnologies.workers.dev/#/dashboard';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [crmUrl, setCrmUrl] = useState(DEFAULT_CRM_URL);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ user: User; crm_url?: string }>('/auth/me');
      setUser(r.user);
      if (r.crm_url) setCrmUrl(r.crm_url);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    refresh();
  }, [refresh]);

  const login = async (email: string, password: string) => {
    await api('/auth/login', { body: { email, password } });
    await refresh();
  };
  const logout = async () => {
    await api('/auth/logout', { body: {} }).catch(() => {});
    setUser(null);
  };

  return <Ctx.Provider value={{ user, crmUrl, loading, login, logout, setUser }}>{children}</Ctx.Provider>;
}

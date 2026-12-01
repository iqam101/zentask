import { useState } from 'react';
import { Lock } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Button, Field, Input } from '@/components/ui';

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email, password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-brand-50 to-[#f7f5f9] px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src="/brand/icon.png" alt="Zenthoz" className="h-14 w-14 rounded-xl shadow-sm" />
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-ink">Zen Task</h1>
          <p className="text-sm text-ink-soft">Zenthoz Technologies workspace</p>
        </div>
        <form onSubmit={submit} className="card space-y-4 p-5">
          <Field label="Email">
            <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </Field>
          <Field label="Password">
            <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <Button type="submit" className="w-full" loading={busy} icon={<Lock className="h-4 w-4" />}>
            Sign in
          </Button>
        </form>
      </div>
    </div>
  );
}

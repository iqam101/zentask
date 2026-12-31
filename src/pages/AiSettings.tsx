import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { ask, Badge, Button, Card, Field, Input, Spinner, useAction } from '@/components/ui';

interface Status { connected: boolean; model: string; usage?: number; limit?: number | null; remaining?: number | null; error?: string }
interface Model { id: string; name: string; input: number; output: number }
const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;

export default function AiSettings() {
  const { data, error, reload } = useApi<Status>('/ai/status');
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [models, setModels] = useState<Model[]>([]);
  const { busy, run } = useAction();
  useEffect(() => { if (data) setModel(data.model); }, [data]);
  useEffect(() => { api<Model[]>('/ai/models').then(setModels).catch(() => {}); }, []);
  if (error) return <Card className="max-w-3xl p-5 text-sm"><p role="alert" className="mb-3 text-red-600">{error}</p><Button variant="secondary" onClick={reload}>Try again</Button></Card>;
  if (!data) return <Spinner />;
  const picked = models.find((m) => m.id === model.trim());
  return (
    <div className="max-w-3xl space-y-4">
      <Card className="space-y-4 p-4 md:p-5">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">OpenRouter key <Badge tone={data.error ? 'red' : data.connected ? 'green' : 'gray'}>{data.error ? 'Problem' : data.connected ? 'Connected' : 'Not connected'}</Badge></h2>
          <p className="mt-1 text-sm text-ink-soft">Lets Zen Task use AI, for example <b>Fill in with AI</b> on the Plan Board. OpenRouter charges your account for each use. AI only runs when someone clicks an AI button, and only that plan's title and notes are sent.</p>
        </div>
        {data.error && <p role="alert" className="text-sm text-red-600">{data.error}</p>}
        {data.connected && !data.error && (
          <p className="rounded-lg bg-[#f5f3f6] px-3 py-2 text-sm">Used with this key so far: <b>{usd(data.usage ?? 0)}</b>{data.limit != null ? <> of its {usd(data.limit)} limit</> : ' (no spending limit set on the key)'}</p>
        )}
        <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-soft">
          <li>Open <a className="text-brand-700 underline" href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">OpenRouter keys</a> and create a key. Setting a credit limit on it is a good idea.</li>
          <li>Copy the key and paste it here. It is tested, then stored encrypted. Nobody can read it back.</li>
        </ol>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={data.connected ? 'Replace the key' : 'API key'} className="min-w-[220px] flex-1"><Input type="password" autoComplete="off" placeholder="sk-or-…" value={key} onChange={(e) => setKey(e.target.value)} /></Field>
          <Button loading={busy} disabled={!key.trim()} onClick={() => run(async () => { await api('/ai/key', { method: 'PUT', body: { key } }); setKey(''); reload(); }, 'OpenRouter is connected')}>Save and test</Button>
          {data.connected && <Button variant="danger" onClick={async () => (await ask('Remove the saved OpenRouter key?')) && run(async () => { await api('/ai/key', { method: 'DELETE' }); reload(); }, 'Key removed')}>Remove</Button>}
        </div>
      </Card>
      <Card className="p-4 md:p-5">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="AI model" hint={picked && picked.input >= 0 ? `${picked.name}: ${usd(picked.input)} in, ${usd(picked.output)} out per million tokens` : 'openrouter/auto picks a model for each request. Type to search for another one'} className="min-w-[220px] flex-1">
            <Input list="ai-models" value={model} onChange={(e) => setModel(e.target.value)} />
          </Field>
          <datalist id="ai-models">{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist>
          <Button variant="secondary" loading={busy} disabled={!model.trim() || model.trim() === data.model} onClick={() => run(async () => { if (models.length && !picked) throw new Error('Choose a model from the list'); await api('/ai/model', { method: 'PUT', body: { model: model.trim() } }); reload(); }, 'Model saved')}>Save model</Button>
        </div>
      </Card>
    </div>
  );
}

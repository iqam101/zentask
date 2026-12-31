import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { db } from '@/lib/api';
import { Button, Card, Empty, Field, Input, Modal, Select, Spinner, Textarea, Toggle, confirmDelete, cx, useAction } from './ui';

export type FieldDef = {
  key: string;
  label: string;
  type?: 'text' | 'textarea' | 'number' | 'date' | 'select' | 'toggle' | 'url' | 'email';
  options?: { value: string; label: string }[];
  required?: boolean;
  placeholder?: string;
  full?: boolean; // span both columns in the form
  hint?: string;
};

export type ColumnDef<T> = {
  label: string;
  render: (row: T) => ReactNode;
  align?: 'right';
  className?: string;
};

export function RecordForm({
  fields,
  value,
  onChange,
}: {
  fields: FieldDef[];
  value: Record<string, any>;
  onChange: (v: Record<string, any>) => void;
}) {
  const set = (k: string, v: unknown) => onChange({ ...value, [k]: v });
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {fields.map((f) => {
        const v = value[f.key];
        const common = { placeholder: f.placeholder, required: f.required };
        let control: ReactNode;
        switch (f.type) {
          case 'textarea':
            control = <Textarea {...common} value={v ?? ''} onChange={(e) => set(f.key, e.target.value)} rows={4} />;
            break;
          case 'number':
            control = <Input {...common} type="number" inputMode="decimal" step="any" value={v ?? ''} onChange={(e) => set(f.key, e.target.value === '' ? null : Number(e.target.value))} />;
            break;
          case 'date':
            control = <Input {...common} type="date" value={(v ?? '').slice(0, 10)} onChange={(e) => set(f.key, e.target.value || null)} />;
            break;
          case 'select':
            control = <Select value={v ?? ''} onChange={(e) => set(f.key, e.target.value || null)} options={f.options ?? []} placeholder={f.required ? undefined : '—'} />;
            break;
          case 'toggle':
            control = <div className="pt-1"><Toggle checked={!!v} onChange={(x) => set(f.key, x ? 1 : 0)} label={f.placeholder} /></div>;
            break;
          default:
            // A text field with `options` offers them as suggestions but still accepts anything.
            control = (
              <>
                <Input {...common} list={f.options ? `dl-${f.key}` : undefined} type={f.type === 'url' ? 'url' : f.type === 'email' ? 'email' : 'text'} value={v ?? ''} onChange={(e) => set(f.key, e.target.value)} />
                {f.options && (
                  <datalist id={`dl-${f.key}`}>
                    {f.options.map((o) => <option key={o.value} value={o.value} />)}
                  </datalist>
                )}
              </>
            );
        }
        return (
          <Field key={f.key} label={f.label + (f.required ? ' *' : '')} hint={f.hint} className={cx((f.full || f.type === 'textarea') && 'sm:col-span-2')}>
            {control}
          </Field>
        );
      })}
    </div>
  );
}

/** Editable list for a simple table: search, add, edit, delete. Table on desktop, cards on phones. */
export function CrudList<T extends { id: string }>({
  table,
  title,
  fields,
  columns,
  mobile,
  filters = {},
  defaults = {},
  searchKeys = [],
  addLabel = 'Add',
  emptyText = 'Nothing here yet',
  sort,
  toolbar,
  onChanged,
  rowActions,
}: {
  table: string;
  title?: ReactNode;
  fields: FieldDef[];
  columns: ColumnDef<T>[];
  mobile: (row: T) => { title: ReactNode; subtitle?: ReactNode; right?: ReactNode };
  filters?: Record<string, string | undefined>;
  defaults?: Record<string, unknown>;
  searchKeys?: (keyof T)[];
  addLabel?: string;
  emptyText?: string;
  sort?: (a: T, b: T) => number;
  toolbar?: ReactNode;
  onChanged?: () => void;
  rowActions?: (row: T, reload: () => void) => ReactNode;
}) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Record<string, any> | null>(null);
  const { busy, run } = useAction();
  const filterKey = JSON.stringify(filters);

  const load = async () => {
    const r = await run(() => db.list<T>(table, filters));
    if (r) setRows(r);
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, filterKey]);

  const shown = useMemo(() => {
    let r = rows ?? [];
    if (q.trim() && searchKeys.length) {
      const s = q.toLowerCase();
      r = r.filter((row) => searchKeys.some((k) => String(row[k] ?? '').toLowerCase().includes(s)));
    }
    return sort ? [...r].sort(sort) : r;
  }, [rows, q, sort, searchKeys]);

  const save = async () => {
    if (!editing) return;
    for (const f of fields) {
      if (f.required && (editing[f.key] === undefined || editing[f.key] === null || editing[f.key] === '')) {
        return run(async () => {
          throw new Error(`${f.label} is required`);
        });
      }
    }
    const body = { ...filters, ...editing };
    const ok = await run(() => (editing.id ? db.update(table, editing.id, body) : db.create(table, body)), editing.id ? 'Saved' : 'Added');
    if (ok) {
      setEditing(null);
      await load();
      onChanged?.();
    }
  };

  const remove = async (row: T) => {
    if (!(await confirmDelete())) return;
    const ok = await run(() => db.remove(table, row.id), 'Deleted');
    if (ok) {
      await load();
      onChanged?.();
    }
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {title && <h2 className="mr-auto text-sm font-semibold text-ink">{title}</h2>}
        {searchKeys.length > 0 && (
          <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ink-faint" />
            <Input className="pl-8" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        )}
        {toolbar}
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ ...defaults })}>
          {addLabel}
        </Button>
      </div>

      {rows === null ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <Card>
          <Empty title={emptyText} />
        </Card>
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden md:block overflow-hidden">
            <div className="scroll-x">
              <table className="w-full text-sm">
                <thead className="bg-[#f5f3f6] text-left text-xs uppercase tracking-wide text-ink-faint">
                  <tr>
                    {columns.map((c) => (
                      <th key={c.label} className={cx('px-4 py-2.5 font-medium', c.align === 'right' && 'text-right')}>
                        {c.label}
                      </th>
                    ))}
                    <th className="w-24" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efecf1]">
                  {shown.map((row) => (
                    <tr key={row.id} className="hover:bg-[#fcfbfd]">
                      {columns.map((c) => (
                        <td key={c.label} className={cx('px-4 py-2.5 align-top', c.align === 'right' && 'text-right tabular whitespace-nowrap', c.className)}>
                          {c.render(row)}
                        </td>
                      ))}
                      <td className="px-2 py-1.5 text-right whitespace-nowrap">
                        {rowActions?.(row, load)}
                        <Button size="icon" variant="ghost" onClick={() => setEditing({ ...row })} aria-label="Edit">
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button size="icon" variant="ghost" onClick={() => remove(row)} aria-label="Delete">
                          <Trash2 className="h-4 w-4 text-red-500" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Phone cards */}
          <div className="space-y-2 md:hidden">
            {shown.map((row) => {
              const m = mobile(row);
              return (
                <Card key={row.id} className="p-3">
                  <button className="flex w-full items-start gap-3 text-left" onClick={() => setEditing({ ...row })}>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-ink">{m.title}</div>
                      {m.subtitle && <div className="mt-0.5 text-xs text-ink-soft">{m.subtitle}</div>}
                    </div>
                    {m.right && <div className="shrink-0 text-right text-sm tabular">{m.right}</div>}
                  </button>
                  {rowActions && <div className="mt-2 flex flex-wrap gap-1">{rowActions(row, load)}</div>}
                </Card>
              );
            })}
          </div>
        </>
      )}

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Edit' : addLabel}
        footer={
          <>
            {editing?.id && (
              <Button variant="danger" className="mr-auto" onClick={() => { const r = editing as T; setEditing(null); remove(r); }}>
                Delete
              </Button>
            )}
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button loading={busy} onClick={save}>
              Save
            </Button>
          </>
        }
      >
        {editing && <RecordForm fields={fields} value={editing} onChange={setEditing} />}
      </Modal>
    </div>
  );
}

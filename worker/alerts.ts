import type { Env } from './env';
import { today } from './env';
import { COLLECTABLE } from './billing';

export interface Alert { id: string; title: string; body: string; path: string }

const lkr = (n: number) => `LKR ${Math.round(n).toLocaleString('en-US')}`;
const POST: Record<string, [string, string]> = {
  waiting: ['Post waiting for your approval', 'Approve it in Ads so it can go out on time.'],
  failed: ['Post did not go out', 'Open Ads to see what went wrong.'],
  missed: ['Post missed its time', 'It was not sent. Open Ads to post it now.'],
};

const posted = (r: Record<string, any>) => `Posted on ${[r.fb_id && 'Facebook', r.ig_id && 'Instagram'].filter(Boolean).join(' and ') || 'your pages'}`;

/** News for the Android app's notifications and the bell on the website. Each id is shown once per phone. Only reads indexed, recent rows. */
export async function alerts(env: Env): Promise<Alert[]> {
  const t = today();
  const day = 86400_000;
  const ago = (n: number) => new Date(Date.parse(t) - n * day).toISOString().slice(0, 10);
  const [due, tasks, posts] = await env.DB.batch<Record<string, any>>([
    env.DB.prepare(
      `SELECT cl.id, COALESCE(NULLIF(cl.business_name, ''), cl.client_name) AS name, p.due_date, SUM(p.amount - p.amount_paid) AS owed
       FROM payments p JOIN contracts c ON c.id = p.contract_id JOIN clients cl ON cl.id = c.client_id
       WHERE ${COLLECTABLE} AND p.due_date BETWEEN ? AND ? GROUP BY cl.id, p.due_date LIMIT 20`,
    ).bind(ago(2), t),
    env.DB.prepare(`SELECT id, title, assignee, due_date FROM tasks WHERE is_completed = 0 AND due_date BETWEEN ? AND ? LIMIT 20`).bind(ago(1), `${t}T99`),
    env.DB.prepare(`SELECT id, title, status, post_at, fb_id, ig_id FROM content_posts WHERE post_at BETWEEN ? AND ? AND status IN ('waiting','posted','failed','missed') LIMIT 20`)
      .bind(new Date(Date.now() - 2 * day).toISOString(), new Date(Date.now() + 2 * day).toISOString()),
  ]);
  return [
    ...due.results.map((r) => ({ id: `due:${r.id}:${r.due_date}`, title: `${r.name}: ${lkr(r.owed)} due`, body: r.due_date === t ? 'Due today. Open the client to send a reminder.' : `Was due on ${r.due_date}. Open the client to send a reminder.`, path: `/clients/${r.id}` })),
    ...tasks.results.map((r) => ({ id: `task:${r.id}:${String(r.due_date).slice(0, 10)}`, title: String(r.title), body: `Task due ${String(r.due_date).slice(0, 10) === t ? 'today' : 'yesterday'}${r.assignee ? ` for ${r.assignee}` : ''}`, path: '/tasks' })),
    ...posts.results.map((r) => ({ id: `post:${r.id}:${r.status}`, ...(r.status === 'posted' ? { title: posted(r), body: String(r.title) } : { title: POST[r.status][0], body: `${r.title}${/[.?!]$/.test(r.title) ? '' : '.'} ${POST[r.status][1]}` }), path: r.status === 'waiting' ? '/ads?tab=posts&approved=no' : '/ads' })),
  ];
}

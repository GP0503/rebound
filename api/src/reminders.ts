import type { Env } from './env';
import { notify } from './notify';
import { now } from './util';

const DAY = 24 * 3600;

interface DueRow {
  id: string;
  initiator_id: string;
  owner_id: string;
  due_at: number;
  title: string;
}

const BASE = `
  SELECT e.id, e.initiator_id, e.owner_id, e.due_at, l.title
  FROM exchanges e
  JOIN listings l ON l.id = e.listing_id
  WHERE e.type = 'lend' AND e.status = 'accepted' AND e.due_at IS NOT NULL`;

function dayLabel(seconds: number): string {
  return new Date(seconds * 1000).toDateString();
}

// Find the loans that need a reminder, write it, and stamp the row so the
// same reminder never goes out twice.
async function sweep(
  db: D1Database,
  stamp: 'reminded_soon_at' | 'reminded_today_at' | 'reminded_overdue_at',
  range: string,
  binds: number[],
  toBoth: boolean,
  title: string,
  text: (row: DueRow) => string
): Promise<number> {
  const rows = await db
    .prepare(`${BASE} AND ${range} AND e.${stamp} IS NULL LIMIT 200`)
    .bind(...binds)
    .all<DueRow>();
  if (!rows.results.length) return 0;

  const t = now();
  for (const row of rows.results) {
    const body = text(row);
    await notify(db, row.initiator_id, title, body, { exchangeId: row.id }, 'lending');
    if (toBoth) {
      await notify(db, row.owner_id, title, body, { exchangeId: row.id }, 'lending');
    }
    await db.prepare(`UPDATE exchanges SET ${stamp} = ? WHERE id = ?`).bind(t, row.id).run();
  }
  return rows.results.length;
}

// Called by the cron trigger and by `npm run reminders`.
export async function sendDueReminders(env: Env): Promise<number> {
  const t = now();

  const soon = await sweep(
    env.DB,
    'reminded_soon_at',
    'e.due_at > ? AND e.due_at <= ?',
    [t, t + 2 * DAY],
    false,
    'Return soon',
    (row) => `“${row.title}” is due back on ${dayLabel(row.due_at)}.`
  );

  const today = await sweep(
    env.DB,
    'reminded_today_at',
    'e.due_at > ? AND e.due_at <= ?',
    [t - DAY, t],
    false,
    'Due today',
    (row) => `“${row.title}” is due back today. Give it back to the owner.`
  );

  const overdue = await sweep(
    env.DB,
    'reminded_overdue_at',
    'e.due_at <= ?',
    [t - DAY],
    true,
    'Book overdue',
    (row) => `“${row.title}” was due on ${dayLabel(row.due_at)} and has not come back.`
  );

  return soon + today + overdue;
}

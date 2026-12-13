import { Hono } from 'hono';
import type { Env } from './env';
import { now } from './util';

type Vars = { userId: string };

interface NotificationRow {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  data: string;
  read_at: number | null;
  created_at: number;
}

function serialize(n: NotificationRow) {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(n.data);
    if (parsed && typeof parsed === 'object') data = parsed as Record<string, unknown>;
  } catch {
    // A bad row must not break the whole list.
  }
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    data,
    readAt: n.read_at,
    createdAt: n.created_at,
  };
}

export async function unreadCount(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL')
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export const notificationRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

// My messages, newest first, plus the unread number for the badge.
notificationRoutes.get('/', async (c) => {
  const userId = c.get('userId');
  const rows = await c.env.DB.prepare(
    'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100'
  )
    .bind(userId)
    .all<NotificationRow>();
  const unread = await unreadCount(c.env.DB, userId);
  return c.json({ notifications: rows.results.map(serialize), unread });
});

// Small call for the badge. It runs often, so it reads one number, not the list.
notificationRoutes.get('/unread', async (c) => {
  return c.json({ unread: await unreadCount(c.env.DB, c.get('userId')) });
});

notificationRoutes.post('/read-all', async (c) => {
  await c.env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL')
    .bind(now(), c.get('userId'))
    .run();
  return c.json({ ok: true });
});

notificationRoutes.post('/:id/read', async (c) => {
  const userId = c.get('userId');
  const row = await c.env.DB.prepare('SELECT id, user_id, read_at FROM notifications WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ id: string; user_id: string; read_at: number | null }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.user_id !== userId) return c.json({ error: 'forbidden' }, 403);
  if (row.read_at === null) {
    await c.env.DB.prepare('UPDATE notifications SET read_at = ? WHERE id = ?').bind(now(), row.id).run();
  }
  return c.json({ ok: true });
});

import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from './env';
import { now } from './util';
import { rateLimit } from './security';

type Vars = { userId: string };

// ---------------------------------------------------------------------------
// Reports and blocks. Two things keep a campus marketplace usable: anyone can
// flag a bad listing, and anyone can stop seeing another student.
// ---------------------------------------------------------------------------

const reportSchema = z.object({
  targetType: z.enum(['listing', 'user']),
  targetId: z.string().min(1).max(60),
  reason: z.enum(['spam', 'wrong_details', 'offensive', 'scam', 'other']),
  note: z.string().max(500).optional(),
});

// True when either student blocked the other. Both directions count, so a block
// also stops the blocked student from starting an exchange with you.
export async function isBlocked(
  db: D1Database,
  a: string,
  b: string
): Promise<boolean> {
  const row = await db
    .prepare(
      'SELECT 1 AS hit FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1'
    )
    .bind(a, b, b, a)
    .first<{ hit: number }>();
  return !!row;
}

export const safetyRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

// Report a listing or a student.
safetyRoutes.post('/reports', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json().catch(() => null);
  const parsed = reportSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'invalid_report' }, 400);
  const d = parsed.data;

  // Ten reports an hour is enough for a real problem, not for a grudge.
  const limit = await rateLimit(c.env.DB, 'report', userId, 10, 3600);
  if (!limit.ok) return c.json({ error: 'too_many_requests' }, 429);

  if (d.targetType === 'listing') {
    const row = await c.env.DB.prepare('SELECT id FROM listings WHERE id = ?')
      .bind(d.targetId)
      .first<{ id: string }>();
    if (!row) return c.json({ error: 'not_found' }, 404);
  } else {
    if (d.targetId === userId) return c.json({ error: 'invalid_report' }, 400);
    const row = await c.env.DB.prepare('SELECT id FROM users WHERE id = ?')
      .bind(d.targetId)
      .first<{ id: string }>();
    if (!row) return c.json({ error: 'not_found' }, 404);
  }

  const existing = await c.env.DB.prepare(
    'SELECT id FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ?'
  )
    .bind(userId, d.targetType, d.targetId)
    .first<{ id: string }>();
  if (existing) return c.json({ error: 'already_reported' }, 409);

  await c.env.DB.prepare(
    'INSERT INTO reports (id, reporter_id, target_type, target_id, reason, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(
      crypto.randomUUID(),
      userId,
      d.targetType,
      d.targetId,
      d.reason,
      d.note ?? null,
      now()
    )
    .run();
  return c.json({ ok: true }, 201);
});

// The students I blocked.
safetyRoutes.get('/blocks', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT b.blocked_id AS id, b.created_at AS blockedAt, u.name
     FROM blocks b JOIN users u ON u.id = b.blocked_id
     WHERE b.blocker_id = ? ORDER BY b.created_at DESC LIMIT 200`
  )
    .bind(c.get('userId'))
    .all<{ id: string; blockedAt: number; name: string | null }>();
  return c.json({
    blocks: rows.results.map((r) => ({
      id: r.id,
      name: r.name ?? 'Student',
      blockedAt: r.blockedAt,
    })),
  });
});

safetyRoutes.post('/blocks/:userId', async (c) => {
  const userId = c.get('userId');
  const target = c.req.param('userId');
  if (target === userId) return c.json({ error: 'own_account' }, 400);
  const row = await c.env.DB.prepare('SELECT id FROM users WHERE id = ?')
    .bind(target)
    .first<{ id: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  await c.env.DB.prepare(
    'INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)'
  )
    .bind(userId, target, now())
    .run();
  return c.json({ ok: true }, 201);
});

safetyRoutes.delete('/blocks/:userId', async (c) => {
  await c.env.DB.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?')
    .bind(c.get('userId'), c.req.param('userId'))
    .run();
  return c.json({ ok: true });
});

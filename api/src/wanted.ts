import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from './env';
import { now } from './util';
import { notify } from './notify';
import { rateLimit } from './security';
import { BRANCH_CODES } from './config';
import { isBlocked } from './safety';

type Vars = { userId: string };

// A board of open asks. Ten open asks per student is plenty and keeps the list
// readable for everyone.
const MAX_OPEN_PER_USER = 10;
// One post tells the asker about at most this many books already in the feed.
const MAX_MATCH_NOTICES = 1;

interface WantedRow {
  id: string;
  user_id: string;
  kind: string;
  title: string;
  author: string | null;
  course_code: string | null;
  max_price: number | null;
  note: string | null;
  branches: string;
  semesters: string;
  status: string;
  created_at: number;
  closed_at: number | null;
  owner_name: string | null;
  owner_branch: string | null;
  owner_semester: number | null;
  owner_rating_avg: number | null;
  owner_rating_count: number | null;
  offers: number;
  my_offer: number;
}

const createSchema = z.object({
  kind: z.enum(['book', 'notes']),
  title: z.string().trim().min(2).max(120),
  author: z.string().trim().max(80).optional(),
  courseCode: z.string().trim().max(40).optional(),
  maxPrice: z.number().int().min(0).max(100000).optional(),
  note: z.string().trim().max(300).optional(),
  branches: z.array(z.enum(BRANCH_CODES as [string, ...string[]])).max(8).optional(),
  semesters: z.array(z.number().int().min(1).max(8)).max(8).optional(),
});

const offerSchema = z.object({
  note: z.string().trim().max(200).optional(),
});

export function serializeWanted(w: WantedRow, viewerId: string) {
  return {
    id: w.id,
    kind: w.kind,
    title: w.title,
    author: w.author,
    courseCode: w.course_code,
    maxPrice: w.max_price,
    note: w.note,
    branches: JSON.parse(w.branches) as string[],
    semesters: JSON.parse(w.semesters) as number[],
    status: w.status,
    createdAt: w.created_at,
    closedAt: w.closed_at,
    owner: {
      id: w.user_id,
      name: w.owner_name ?? 'Student',
      branch: w.owner_branch,
      semester: w.owner_semester,
      ratingAvg: w.owner_rating_avg ?? 0,
      ratingCount: w.owner_rating_count ?? 0,
    },
    offers: w.offers ?? 0,
    myOffer: (w.my_offer ?? 0) > 0,
    mine: w.user_id === viewerId,
  };
}

// Every read of the board uses this join, so the count and the "I offered too"
// flag always come with the row.
const SELECT = `
  SELECT w.*, u.name AS owner_name, u.branch AS owner_branch, u.semester AS owner_semester,
         u.rating_avg AS owner_rating_avg, u.rating_count AS owner_rating_count,
         (SELECT COUNT(*) FROM wanted_offers o WHERE o.wanted_id = w.id) AS offers,
         (SELECT COUNT(*) FROM wanted_offers o WHERE o.wanted_id = w.id AND o.user_id = ?) AS my_offer
  FROM wanted w JOIN users u ON u.id = w.user_id
`;

export const wantedRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

// The board: open asks, newest first. A block hides both ways.
wantedRoutes.get('/', async (c) => {
  const userId = c.get('userId');
  const q = c.req.query();
  const clauses: string[] = [];
  const binds: (string | number)[] = [userId];

  if (q.mine === '1') {
    clauses.push('w.user_id = ?');
    binds.push(userId);
    if (q.status && ['open', 'found', 'closed'].includes(q.status)) {
      clauses.push('w.status = ?');
      binds.push(q.status);
    } else {
      clauses.push("w.status != 'closed'");
    }
  } else {
    clauses.push("w.status = 'open'");
    clauses.push('w.user_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)');
    binds.push(userId);
    clauses.push('w.user_id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)');
    binds.push(userId);
    if (q.forMe === '1') {
      // My own branch and semester, so the first thing a student sees is useful.
      const me = await c.env.DB.prepare('SELECT branch, semester FROM users WHERE id = ?')
        .bind(userId)
        .first<{ branch: string | null; semester: number | null }>();
      if (me?.branch) {
        clauses.push("(w.branches = '[]' OR w.branches LIKE ?)");
        binds.push(`%"${me.branch}"%`);
      }
      if (me?.semester) {
        clauses.push("(w.semesters = '[]' OR w.semesters LIKE ?)");
        binds.push(`%${me.semester}%`);
      }
    }
  }

  if (q.q) {
    clauses.push('(w.title LIKE ? OR w.author LIKE ? OR w.course_code LIKE ?)');
    const like = `%${q.q.slice(0, 80)}%`;
    binds.push(like, like, like);
  }

  const rows = await c.env.DB.prepare(
    `${SELECT} WHERE ${clauses.join(' AND ')} ORDER BY w.created_at DESC LIMIT 60`
  )
    .bind(...binds)
    .all<WantedRow>();

  return c.json({ wanted: rows.results.map((w) => serializeWanted(w, userId)) });
});

// Post an ask. If the feed already has a book that fits, the asker gets one
// message about it, so the board pays off at once.
wantedRoutes.post('/', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'invalid_wanted' }, 400);
  const d = parsed.data;

  const limit = await rateLimit(c.env.DB, 'wanted-create', userId, 20, 3600);
  if (!limit.ok) return c.json({ error: 'too_many_requests' }, 429);

  const open = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM wanted WHERE user_id = ? AND status = 'open'")
    .bind(userId)
    .first<{ n: number }>();
  if ((open?.n ?? 0) >= MAX_OPEN_PER_USER) return c.json({ error: 'wanted_limit' }, 409);

  const id = crypto.randomUUID();
  const t = now();
  await c.env.DB.prepare(
    `INSERT INTO wanted (id, user_id, kind, title, author, course_code, max_price, note,
       branches, semesters, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`
  )
    .bind(
      id,
      userId,
      d.kind,
      d.title,
      d.author ?? null,
      d.courseCode ?? null,
      d.maxPrice ?? null,
      d.note ?? null,
      JSON.stringify(d.branches ?? []),
      JSON.stringify(d.semesters ?? []),
      t
    )
    .run();

  // A quick look for a matching book that is already up.
  if (d.title.length >= 3) {
    const like = `%${d.title.slice(0, 60)}%`;
    const hits = await c.env.DB.prepare(
      `SELECT id, title FROM listings
       WHERE status = 'active' AND owner_id != ?
         AND (title LIKE ? OR (author IS NOT NULL AND author LIKE ?) OR (course_code IS NOT NULL AND course_code LIKE ?))
       ORDER BY created_at DESC LIMIT ?`
    )
      .bind(userId, like, like, like, MAX_MATCH_NOTICES)
      .all<{ id: string; title: string }>();
    const hit = hits.results[0];
    if (hit) {
      await notify(
        c.env.DB,
        userId,
        'A book for your ask is up',
        `“${hit.title}” is in the feed now.`,
        { listingId: hit.id },
        'wanted'
      );
    }
  }

  const row = await c.env.DB.prepare(`${SELECT} WHERE w.id = ?`).bind(userId, id).first<WantedRow>();
  return c.json({ wanted: serializeWanted(row!, userId) }, 201);
});

// "I have this". One offer per student per ask. The asker gets a message.
wantedRoutes.post('/:id/offer', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT id, user_id, title, status FROM wanted WHERE id = ?')
    .bind(id)
    .first<{ id: string; user_id: string; title: string; status: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.status !== 'open') return c.json({ error: 'wanted_closed' }, 409);
  if (row.user_id === userId) return c.json({ error: 'own_wanted' }, 400);
  if (await isBlocked(c.env.DB, userId, row.user_id)) return c.json({ error: 'not_found' }, 404);

  const limit = await rateLimit(c.env.DB, 'wanted-offer', userId, 60, 3600);
  if (!limit.ok) return c.json({ error: 'too_many_requests' }, 429);

  const body = await c.req.json().catch(() => null);
  const parsed = offerSchema.safeParse(body ?? {});
  if (!parsed.success) return c.json({ error: 'invalid_offer' }, 400);

  const seen = await c.env.DB.prepare('SELECT id FROM wanted_offers WHERE wanted_id = ? AND user_id = ?')
    .bind(id, userId)
    .first<{ id: string }>();
  if (seen) return c.json({ error: 'already_offered' }, 409);

  await c.env.DB.prepare(
    'INSERT INTO wanted_offers (id, wanted_id, user_id, note, created_at) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(crypto.randomUUID(), id, userId, parsed.data.note ?? null, now())
    .run();

  const me = await c.env.DB.prepare('SELECT name FROM users WHERE id = ?')
    .bind(userId)
    .first<{ name: string | null }>();
  await notify(
    c.env.DB,
    row.user_id,
    'Someone has this book',
    `${me?.name ?? 'A student'} answered your ask for “${row.title}”.`,
    { wantedId: id },
    'wanted'
  );

  return c.json({ ok: true });
});

// The asker closes the ask: found, or gone.
wantedRoutes.post('/:id/close', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json().catch(() => null);
  const status = body?.status === 'found' ? 'found' : 'closed';
  const row = await c.env.DB.prepare('SELECT id, user_id FROM wanted WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ id: string; user_id: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.user_id !== userId) return c.json({ error: 'forbidden' }, 403);
  await c.env.DB.prepare('UPDATE wanted SET status = ?, closed_at = ? WHERE id = ?')
    .bind(status, now(), row.id)
    .run();
  return c.json({ ok: true });
});

// Delete own ask. Offers go with it.
wantedRoutes.delete('/:id', async (c) => {
  const userId = c.get('userId');
  const row = await c.env.DB.prepare('SELECT id, user_id FROM wanted WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ id: string; user_id: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.user_id !== userId) return c.json({ error: 'forbidden' }, 403);
  await c.env.DB.prepare('DELETE FROM wanted_offers WHERE wanted_id = ?').bind(row.id).run();
  await c.env.DB.prepare('DELETE FROM wanted WHERE id = ?').bind(row.id).run();
  return c.json({ ok: true });
});

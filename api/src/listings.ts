import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from './env';
import { now } from './util';
import { rateLimit } from './security';
import { BRANCH_CODES } from './config';
import { matchWishlists } from './wishlist';
import { isBlocked } from './safety';

type Vars = { userId: string };

// Only these fields can change after publish. Every value is checked, so a
// broken or hostile body cannot write a bad row.
const patchSchema = z.object({
  status: z.enum(['active', 'paused', 'completed']).optional(),
  price: z.number().int().min(0).max(100000).optional(),
  deposit: z.number().int().min(0).max(100000).nullable().optional(),
  lendDays: z.number().int().min(1).max(120).nullable().optional(),
  description: z.string().max(1000).nullable().optional(),
  photos: z.array(z.string().url().max(500)).max(5).optional(),
});

const createSchema = z
  .object({
    kind: z.enum(['book', 'notes']),
    category: z.enum(['academic', 'novel', 'notes']),
    title: z.string().min(2).max(120),
    author: z.string().max(80).optional(),
    edition: z.string().max(40).optional(),
    description: z.string().max(1000).optional(),
    courseCode: z.string().max(40).optional(),
    branches: z.array(z.enum(BRANCH_CODES as [string, ...string[]])).max(8).optional(),
    semesters: z.array(z.number().int().min(1).max(8)).max(8).optional(),
    mode: z.enum(['sell', 'lend', 'both']),
    price: z.number().int().min(0).max(100000),
    deposit: z.number().int().min(0).max(100000).optional(),
    lendDays: z.number().int().min(1).max(120).optional(),
    condition: z.enum(['new', 'like_new', 'good', 'worn']),
    highlightDensity: z.enum(['clean', 'light', 'heavy']).optional(),
    photos: z.array(z.string().url().max(500)).max(5).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.category === 'academic' && (!v.semesters || v.semesters.length === 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'academic_listings_need_semesters', path: ['semesters'] });
    }
    if ((v.mode === 'lend' || v.mode === 'both') && !v.lendDays) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'lend_mode_needs_lend_days', path: ['lendDays'] });
    }
  });

export interface ListingRow {
  id: string;
  owner_id: string;
  kind: string;
  category: string;
  title: string;
  author: string | null;
  edition: string | null;
  description: string | null;
  course_code: string | null;
  branches: string;
  semesters: string;
  mode: string;
  price: number;
  deposit: number | null;
  lend_days: number | null;
  condition: string;
  highlight_density: string | null;
  photos: string;
  status: string;
  view_count: number;
  created_at: number;
  updated_at: number;
  owner_name?: string | null;
  owner_branch?: string | null;
  owner_semester?: number | null;
  owner_rating_avg?: number;
  owner_rating_count?: number;
}

export function serializeListing(l: ListingRow) {
  return {
    id: l.id,
    owner: {
      id: l.owner_id,
      name: l.owner_name ?? 'Student',
      branch: l.owner_branch ?? null,
      semester: l.owner_semester ?? null,
      ratingAvg: l.owner_rating_avg ?? 0,
      ratingCount: l.owner_rating_count ?? 0,
    },
    kind: l.kind,
    category: l.category,
    title: l.title,
    author: l.author,
    edition: l.edition,
    description: l.description,
    courseCode: l.course_code,
    branches: JSON.parse(l.branches),
    semesters: JSON.parse(l.semesters),
    mode: l.mode,
    price: l.price,
    deposit: l.deposit,
    lendDays: l.lend_days,
    condition: l.condition,
    highlightDensity: l.highlight_density,
    photos: JSON.parse(l.photos),
    status: l.status,
    viewCount: l.view_count ?? 0,
    createdAt: l.created_at,
    updatedAt: l.updated_at,
  };
}

// Photos must point at our own storage: /photos/<uuid>.<ext>.
const PHOTO_PATH = /^\/photos\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

// A listing may only point at photos this student uploaded. Rows from before
// the owner column existed have no owner, and they stay allowed.
async function photosAreOurs(env: Env, urls: string[], userId: string): Promise<boolean> {
  for (const url of urls) {
    let path: string;
    try {
      path = new URL(url).pathname;
    } catch {
      return false;
    }
    if (!PHOTO_PATH.test(path)) return false;
    const known = await env.DB.prepare('SELECT owner_id FROM photo_keys WHERE key = ?')
      .bind(path.slice(1))
      .first<{ owner_id: string | null }>();
    if (!known) return false;
    if (known.owner_id && known.owner_id !== userId) return false;
  }
  return true;
}

// Remove photos that no live listing points at, so deleted listings do not
// leave images online and do not hold KV space forever.
export async function deletePhotosIfUnused(env: Env, urls: string[]): Promise<void> {
  for (const url of urls) {
    let key: string;
    try {
      key = new URL(url).pathname.slice(1);
    } catch {
      continue;
    }
    const stillUsed = await env.DB.prepare(
      "SELECT 1 AS hit FROM listings WHERE status != 'deleted' AND photos LIKE ? LIMIT 1"
    )
      .bind(`%"${key}"%`)
      .first<{ hit: number }>();
    if (stillUsed) continue;
    await env.PHOTOS.delete(key);
    await env.DB.prepare('DELETE FROM photo_keys WHERE key = ?').bind(key).run();
  }
}

export const listingRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

// Create
listingRoutes.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'invalid_listing', detail: parsed.error.issues[0]?.message }, 400);
  }
  const d = parsed.data;
  // 20 listings per hour is plenty for one student.
  const limit = await rateLimit(c.env.DB, 'listing-create', c.get('userId'), 20, 3600);
  if (!limit.ok) return c.json({ error: 'too_many_requests' }, 429);
  if (
    d.photos &&
    d.photos.length > 0 &&
    !(await photosAreOurs(c.env, d.photos, c.get('userId')))
  ) {
    return c.json({ error: 'invalid_photos' }, 400);
  }
  const t = now();
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO listings (id, owner_id, kind, category, title, author, edition, description, course_code,
      branches, semesters, mode, price, deposit, lend_days, condition, highlight_density, photos, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      c.get('userId'),
      d.kind,
      d.category,
      d.title,
      d.author ?? null,
      d.edition ?? null,
      d.description ?? null,
      d.courseCode ?? null,
      JSON.stringify(d.branches ?? []),
      JSON.stringify(d.semesters ?? []),
      d.mode,
      d.price,
      d.deposit ?? null,
      d.lendDays ?? null,
      d.condition,
      d.highlightDensity ?? null,
      JSON.stringify(d.photos ?? []),
      t,
      t
    )
    .run();
  const row = await c.env.DB.prepare(
    `SELECT l.*, u.name AS owner_name, u.branch AS owner_branch, u.semester AS owner_semester,
            u.rating_avg AS owner_rating_avg, u.rating_count AS owner_rating_count
     FROM listings l JOIN users u ON u.id = l.owner_id WHERE l.id = ?`
  )
    .bind(id)
    .first<ListingRow>();

  // Tell the students whose saved search this book fits. A failed message must
  // not lose the listing, so the error is swallowed on purpose.
  try {
    await matchWishlists(c.env, {
      id,
      ownerId: c.get('userId'),
      title: d.title,
      author: d.author ?? null,
      courseCode: d.courseCode ?? null,
      price: d.price,
      branches: d.branches ?? [],
      semesters: d.semesters ?? [],
    });
  } catch {
    // ignore
  }

  return c.json({ listing: serializeListing(row!) }, 201);
});

// List with filters
listingRoutes.get('/', async (c) => {
  const q = c.req.query();
  const mine = q.mine === '1';
  const clauses: string[] = [];
  const binds: (string | number)[] = [];

  if (mine) {
    clauses.push('l.owner_id = ?');
    binds.push(c.get('userId'));
    if (q.status && ['active', 'paused', 'completed'].includes(q.status)) {
      clauses.push('l.status = ?');
      binds.push(q.status);
    } else {
      clauses.push("l.status != 'deleted'");
    }
  } else {
    clauses.push("l.status = 'active'");
    // A block works both ways: you stop seeing their listings, and they stop
    // seeing yours.
    clauses.push(
      'l.owner_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)'
    );
    binds.push(c.get('userId'));
    clauses.push(
      'l.owner_id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)'
    );
    binds.push(c.get('userId'));
  }

  if (q.category) {
    clauses.push('l.category = ?');
    binds.push(q.category);
  }
  if (q.branch && (BRANCH_CODES as readonly string[]).includes(q.branch)) {
    clauses.push('l.branches LIKE ?');
    binds.push(`%"${q.branch}"%`);
  }
  if (q.semester) {
    const s = Number(q.semester);
    if (Number.isInteger(s) && s >= 1 && s <= 8) {
      clauses.push('l.semesters LIKE ?');
      binds.push(`%${s}%`);
    }
  }
  if (q.free === '1') clauses.push('l.price = 0');
  if (q.maxPrice) {
    const max = Number(q.maxPrice);
    if (Number.isInteger(max) && max >= 0) {
      clauses.push('l.price <= ?');
      binds.push(max);
    }
  }
  if (q.q) {
    clauses.push('(l.title LIKE ? OR l.author LIKE ? OR l.course_code LIKE ?)');
    // The search text is cut, so a huge string cannot slow the query.
    const like = `%${q.q.slice(0, 80)}%`;
    binds.push(like, like, like);
  }
  if (q.ownerId) {
    clauses.push('l.owner_id = ?');
    binds.push(q.ownerId);
  }

  const order =
    q.sort === 'price_asc'
      ? 'l.price ASC, l.created_at DESC'
      : q.sort === 'price_desc'
        ? 'l.price DESC, l.created_at DESC'
        : 'l.created_at DESC';
  // A bad or negative limit used to mean "no limit". It now always falls
  // between 1 and 100.
  const asked = Number(q.limit);
  const limit = Number.isFinite(asked) && asked > 0 ? Math.min(Math.trunc(asked), 100) : 50;
  const rows = await c.env.DB.prepare(
    `SELECT l.*, u.name AS owner_name, u.branch AS owner_branch, u.semester AS owner_semester,
            u.rating_avg AS owner_rating_avg, u.rating_count AS owner_rating_count
     FROM listings l JOIN users u ON u.id = l.owner_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY ${order} LIMIT ?`
  )
    .bind(...binds, limit)
    .all<ListingRow>();
  return c.json({ listings: rows.results.map(serializeListing) });
});

// Get one
listingRoutes.get('/:id', async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT l.*, u.name AS owner_name, u.branch AS owner_branch, u.semester AS owner_semester,
            u.rating_avg AS owner_rating_avg, u.rating_count AS owner_rating_count
     FROM listings l JOIN users u ON u.id = l.owner_id WHERE l.id = ?`
  )
    .bind(c.req.param('id'))
    .first<ListingRow>();
  if (!row || row.status === 'deleted') return c.json({ error: 'not_found' }, 404);
  const userId = c.get('userId');
  if (row.owner_id !== userId) {
    if (await isBlocked(c.env.DB, userId, row.owner_id)) {
      return c.json({ error: 'not_found' }, 404);
    }
    // Opening the page counts as one view per student. A refresh does not
    // count again, because the pair (listing, student) is the primary key.
    const seen = await c.env.DB.prepare(
      'SELECT 1 AS hit FROM listing_views WHERE listing_id = ? AND user_id = ?'
    )
      .bind(row.id, userId)
      .first<{ hit: number }>();
    if (!seen) {
      await c.env.DB.prepare(
        'INSERT OR IGNORE INTO listing_views (listing_id, user_id, created_at) VALUES (?, ?, ?)'
      )
        .bind(row.id, userId, now())
        .run();
      await c.env.DB.prepare('UPDATE listings SET view_count = view_count + 1 WHERE id = ?')
        .bind(row.id)
        .run();
      row.view_count = (row.view_count ?? 0) + 1;
    }
  }
  return c.json({ listing: serializeListing(row) });
});

// Patch (owner only) — status changes and field edits
listingRoutes.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const userId = c.get('userId');
  const row = await c.env.DB.prepare('SELECT * FROM listings WHERE id = ?').bind(id).first<ListingRow>();
  if (!row || row.status === 'deleted') return c.json({ error: 'not_found' }, 404);
  if (row.owner_id !== userId) return c.json({ error: 'forbidden' }, 403);

  const body = await c.req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.path[0];
    return c.json({ error: first === 'status' ? 'invalid_status' : 'invalid_input' }, 400);
  }
  const d = parsed.data;

  if (d.photos && !(await photosAreOurs(c.env, d.photos, userId))) {
    return c.json({ error: 'invalid_photos' }, 400);
  }

  const sets: string[] = [];
  const binds: (string | number | null)[] = [];
  const put = (col: string, value: string | number | null) => {
    sets.push(`${col} = ?`);
    binds.push(value);
  };
  if (d.status !== undefined) put('status', d.status);
  if (d.price !== undefined) put('price', d.price);
  if (d.deposit !== undefined) put('deposit', d.deposit);
  if (d.lendDays !== undefined) put('lend_days', d.lendDays);
  if (d.description !== undefined) put('description', d.description);
  if (d.photos !== undefined) put('photos', JSON.stringify(d.photos));

  // A book that is out on loan cannot go back to the feed.
  if (d.status === 'active') {
    const open = await c.env.DB.prepare(
      "SELECT id FROM exchanges WHERE listing_id = ? AND status IN ('requested','accepted')"
    )
      .bind(id)
      .first<{ id: string }>();
    if (open) return c.json({ error: 'listing_busy' }, 409);
  }
  if (sets.length === 0) return c.json({ error: 'nothing_to_update' }, 400);

  sets.push('updated_at = ?');
  binds.push(now());
  binds.push(id);
  await c.env.DB.prepare(`UPDATE listings SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();

  // A photo taken out of the listing has no owner, so it goes away.
  if (d.photos !== undefined) {
    const before: string[] = JSON.parse(row.photos);
    await deletePhotosIfUnused(
      c.env,
      before.filter((url) => !d.photos!.includes(url))
    );
  }
  return c.json({ ok: true });
});

// Soft delete (owner only)
listingRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const userId = c.get('userId');
  const row = await c.env.DB.prepare('SELECT owner_id, photos FROM listings WHERE id = ?')
    .bind(id)
    .first<{ owner_id: string; photos: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.owner_id !== userId) return c.json({ error: 'forbidden' }, 403);
  await c.env.DB.prepare("UPDATE listings SET status = 'deleted', updated_at = ? WHERE id = ?").bind(now(), id).run();
  // The photos of a deleted listing must not stay public.
  await deletePhotosIfUnused(c.env, JSON.parse(row.photos) as string[]);
  return c.json({ ok: true });
});

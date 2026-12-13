import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from './env';
import { now } from './util';
import { notify } from './notify';
import { BRANCH_CODES } from './config';

type Vars = { userId: string };

// Each new listing reads these rows. Ten saved searches per student keeps that
// read small and stops one person from slowing every listing for everyone.
const MAX_WISHLISTS_PER_USER = 10;
// One listing tells at most this many students. Each notice is a database
// write, and one request may only do so many.
const MAX_NOTICES_PER_LISTING = 25;

interface WishlistRow {
  id: string;
  user_id: string;
  query: string;
  max_price: number | null;
  branches: string;
  semesters: string;
  created_at: number;
}

const createSchema = z.object({
  query: z.string().trim().max(80).optional(),
  maxPrice: z.number().int().min(0).max(100000).optional(),
  branches: z.array(z.enum(BRANCH_CODES as [string, ...string[]])).max(8).optional(),
  semesters: z.array(z.number().int().min(1).max(8)).max(8).optional(),
});

function parseList<T>(raw: string): T[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function serialize(w: WishlistRow) {
  return {
    id: w.id,
    query: w.query,
    maxPrice: w.max_price,
    branches: parseList<string>(w.branches),
    semesters: parseList<number>(w.semesters),
    createdAt: w.created_at,
  };
}

export const wishlistRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

wishlistRoutes.get('/', async (c) => {
  const rows = await c.env.DB.prepare('SELECT * FROM wishlists WHERE user_id = ? ORDER BY created_at DESC')
    .bind(c.get('userId'))
    .all<WishlistRow>();
  return c.json({ wishlists: rows.results.map(serialize) });
});

wishlistRoutes.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createSchema.safeParse(body ?? {});
  if (!parsed.success) return c.json({ error: 'invalid_wishlist' }, 400);
  const d = parsed.data;
  const query = (d.query ?? '').trim();
  const maxPrice = d.maxPrice ?? null;
  const branches = d.branches ?? [];
  const semesters = d.semesters ?? [];

  // An empty save would match every book. Ask for one filter.
  if (!query && maxPrice === null && !branches.length && !semesters.length) {
    return c.json({ error: 'invalid_wishlist' }, 400);
  }

  const userId = c.get('userId');

  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM wishlists WHERE user_id = ?')
    .bind(userId)
    .first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_WISHLISTS_PER_USER) {
    return c.json({ error: 'wishlist_limit' }, 409);
  }
  const same = await c.env.DB.prepare(
    `SELECT * FROM wishlists WHERE user_id = ? AND lower(query) = lower(?) AND
     COALESCE(max_price, -1) = COALESCE(?, -1) AND branches = ? AND semesters = ?`
  )
    .bind(userId, query, maxPrice, JSON.stringify(branches), JSON.stringify(semesters))
    .first<WishlistRow>();
  if (same) return c.json({ wishlist: serialize(same), existing: true });

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    'INSERT INTO wishlists (id, user_id, query, max_price, branches, semesters, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, userId, query, maxPrice, JSON.stringify(branches), JSON.stringify(semesters), now())
    .run();

  const row = await c.env.DB.prepare('SELECT * FROM wishlists WHERE id = ?').bind(id).first<WishlistRow>();
  return c.json({ wishlist: serialize(row!), existing: false }, 201);
});

wishlistRoutes.delete('/:id', async (c) => {
  const row = await c.env.DB.prepare('SELECT id, user_id FROM wishlists WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ id: string; user_id: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.user_id !== c.get('userId')) return c.json({ error: 'forbidden' }, 403);
  await c.env.DB.prepare('DELETE FROM wishlists WHERE id = ?').bind(row.id).run();
  return c.json({ ok: true });
});

// Called when a listing is created. The database does the matching, so one
// listing reads only the searches that fit it. A person with two matching
// searches still gets one message.
export async function matchWishlists(
  env: Env,
  listing: {
    id: string;
    ownerId: string;
    title: string;
    author: string | null;
    courseCode: string | null;
    price: number;
    branches: string[];
    semesters: number[];
  }
): Promise<number> {
  const haystack = `${listing.title} ${listing.author ?? ''} ${listing.courseCode ?? ''}`.toLowerCase();
  const branches = JSON.stringify(listing.branches);
  const semesters = JSON.stringify(listing.semesters);

  // A saved search fits when its word is in the title, author or course code,
  // its price is high enough, and its branch and semester lists overlap (or are
  // empty). The empty-array checks use the JSON helpers, so both sides are
  // compared as real lists.
  const rows = await env.DB.prepare(
    `SELECT * FROM wishlists
     WHERE user_id != ?
       AND (query = '' OR instr(?, lower(query)) > 0)
       AND (max_price IS NULL OR max_price >= ?)
       AND (branches = '[]' OR ? = '[]'
            OR EXISTS (SELECT 1 FROM json_each(wishlists.branches) b
                       WHERE b.value IN (SELECT value FROM json_each(?))))
       AND (semesters = '[]' OR ? = '[]'
            OR EXISTS (SELECT 1 FROM json_each(wishlists.semesters) s
                       WHERE s.value IN (SELECT value FROM json_each(?))))
     ORDER BY created_at DESC LIMIT 100`
  )
    .bind(
      listing.ownerId,
      haystack,
      listing.price,
      branches,
      branches,
      semesters,
      semesters
    )
    .all<WishlistRow>();
  if (!rows.results.length) return 0;

  const told = new Set<string>();
  for (const w of rows.results) {
    if (told.has(w.user_id)) continue;
    if (told.size >= MAX_NOTICES_PER_LISTING) break;
    told.add(w.user_id);
    await notify(
      env.DB,
      w.user_id,
      'A book you want is up',
      `“${listing.title}” matches a search you saved.`,
      { listingId: listing.id },
      'wishlist'
    );
  }
  return told.size;
}

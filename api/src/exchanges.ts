import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import type { Env } from './env';
import { notify } from './notify';
import { now } from './util';
import { rateLimit, safeEqual } from './security';
import { isBlocked } from './safety';

type Vars = { userId: string };

// A request that nobody answers dies after 3 days.
const REQUEST_TTL = 3 * 24 * 3600;
// A handoff QR code stays valid for 10 minutes.
const QR_TTL = 10 * 60;

// Six letters and digits a person can read and say out loud. No I, O, 0 or 1,
// so the code is never mistaken for a look-alike.
const CODE_ALPHABET = 'ACDEFGHJKLMNPQRTVWXY2346789';

function shortCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let out = '';
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

// A typed code may arrive in lower case or with spaces. Keep only the letters.
function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const requestSchema = z.object({
  listingId: z.string().min(1).max(60),
  type: z.enum(['buy', 'lend']),
  note: z.string().max(300).optional(),
});

const rateSchema = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z.string().max(300).optional(),
});

export interface ExchangeRow {
  id: string;
  listing_id: string;
  owner_id: string;
  initiator_id: string;
  type: string;
  status: string;
  qr_token: string | null;
  handoff_code: string | null;
  qr_expires_at: number | null;
  deposit_amount: number | null;
  due_at: number | null;
  completed_at: number | null;
  returned_at: number | null;
  return_marked_at: number | null;
  note: string | null;
  created_at: number;
  updated_at: number;
  listing_title: string;
  listing_photos: string;
  listing_price: number;
  listing_mode: string;
  listing_status: string;
  owner_name: string | null;
  initiator_name: string | null;
}

const SELECT = `
  SELECT e.*, l.title AS listing_title, l.photos AS listing_photos, l.price AS listing_price,
         l.mode AS listing_mode, l.status AS listing_status,
         o.name AS owner_name, i.name AS initiator_name
  FROM exchanges e
  JOIN listings l ON l.id = e.listing_id
  JOIN users o ON o.id = e.owner_id
  JOIN users i ON i.id = e.initiator_id
`;

function serialize(row: ExchangeRow, viewerId: string, myRating: number | null) {
  const role = row.owner_id === viewerId ? 'owner' : 'initiator';
  const qrLive =
    role === 'initiator' &&
    row.status === 'accepted' &&
    !!row.qr_token &&
    (row.qr_expires_at ?? 0) > now();
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    note: row.note,
    role,
    listing: {
      id: row.listing_id,
      title: row.listing_title,
      photos: JSON.parse(row.listing_photos) as string[],
      price: row.listing_price,
      mode: row.listing_mode,
      status: row.listing_status,
    },
    partner: {
      id: role === 'owner' ? row.initiator_id : row.owner_id,
      name: (role === 'owner' ? row.initiator_name : row.owner_name) ?? 'Student',
    },
    qrToken: qrLive ? row.qr_token : null,
    // The same value in a form a person can type. Only the requester sees it.
    handoffCode: qrLive ? row.handoff_code : null,
    qrExpiresAt: qrLive ? row.qr_expires_at : null,
    depositAmount: row.deposit_amount,
    dueAt: row.due_at,
    completedAt: row.completed_at,
    returnMarkedAt: row.return_marked_at,
    returnedAt: row.returned_at,
    // The lender got the book back after the due date. The rating prompt says so.
    lateReturn: row.type === 'lend' && !!row.due_at && !!row.returned_at && row.returned_at > row.due_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    myRating,
  };
}

async function ratingMap(db: D1Database, viewerId: string): Promise<Map<string, number>> {
  const rows = await db
    .prepare('SELECT exchange_id, stars FROM ratings WHERE rater_id = ?')
    .bind(viewerId)
    .all<{ exchange_id: string; stars: number }>();
  return new Map(rows.results.map((r) => [r.exchange_id, r.stars]));
}

export const exchangeRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

// Create a request
exchangeRoutes.post('/', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const d = parsed.data;

  // Stop one student from flooding an owner with requests.
  const limit = await rateLimit(c.env.DB, 'exchange-create', userId, 30, 3600);
  if (!limit.ok) return c.json({ error: 'too_many_requests' }, 429);

  const listing = await c.env.DB.prepare(
    'SELECT id, owner_id, mode, status, title, deposit, lend_days FROM listings WHERE id = ?'
  )
    .bind(d.listingId)
    .first<{
      id: string;
      owner_id: string;
      mode: string;
      status: string;
      title: string;
      deposit: number | null;
      lend_days: number | null;
    }>();
  if (!listing || listing.status !== 'active') return c.json({ error: 'not_found' }, 404);
  if (listing.owner_id === userId) return c.json({ error: 'own_listing' }, 400);
  if (await isBlocked(c.env.DB, userId, listing.owner_id)) {
    return c.json({ error: 'not_found' }, 404);
  }
  if (listing.mode === 'sell' && d.type !== 'buy') return c.json({ error: 'not_for_lend' }, 400);
  if (listing.mode === 'lend' && d.type !== 'lend') return c.json({ error: 'not_for_sale' }, 400);

  const open = await c.env.DB.prepare(
    "SELECT id FROM exchanges WHERE listing_id = ? AND initiator_id = ? AND status IN ('requested','accepted')"
  )
    .bind(listing.id, userId)
    .first<{ id: string }>();
  if (open) return c.json({ error: 'already_requested', exchangeId: open.id }, 409);

  const id = crypto.randomUUID();
  const t = now();
  await c.env.DB.prepare(
    `INSERT INTO exchanges (id, listing_id, owner_id, initiator_id, type, status, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'requested', ?, ?, ?)`
  )
    .bind(id, listing.id, listing.owner_id, userId, d.type, d.note ?? null, t, t)
    .run();

  await notify(
    c.env.DB,
    listing.owner_id,
    'New request',
    `Someone asked for “${listing.title}”.`,
    { exchangeId: id }
  );

  const row = await c.env.DB.prepare(`${SELECT} WHERE e.id = ?`).bind(id).first<ExchangeRow>();
  return c.json({ exchange: serialize(row!, userId, null) }, 201);
});

// My exchanges, split by role
exchangeRoutes.get('/', async (c) => {
  const userId = c.get('userId');
  const t = now();
  await c.env.DB.prepare(
    "UPDATE exchanges SET status = 'expired', updated_at = ? WHERE status = 'requested' AND created_at < ?"
  )
    .bind(t, t - REQUEST_TTL)
    .run();

  const rows = await c.env.DB.prepare(
    `${SELECT} WHERE e.owner_id = ? OR e.initiator_id = ? ORDER BY e.updated_at DESC LIMIT 100`
  )
    .bind(userId, userId)
    .all<ExchangeRow>();
  const ratings = await ratingMap(c.env.DB, userId);

  const incoming: unknown[] = [];
  const outgoing: unknown[] = [];
  for (const row of rows.results) {
    const item = serialize(row, userId, ratings.get(row.id) ?? null);
    (item.role === 'owner' ? incoming : outgoing).push(item);
  }
  return c.json({ incoming, outgoing });
});

// One exchange
exchangeRoutes.get('/:id', async (c) => {
  const userId = c.get('userId');
  const row = await c.env.DB.prepare(`${SELECT} WHERE e.id = ?`)
    .bind(c.req.param('id'))
    .first<ExchangeRow>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.owner_id !== userId && row.initiator_id !== userId) {
    return c.json({ error: 'forbidden' }, 403);
  }
  const ratings = await ratingMap(c.env.DB, userId);
  return c.json({ exchange: serialize(row, userId, ratings.get(row.id) ?? null) });
});

async function loadForAction(c: Context<{ Bindings: Env; Variables: Vars }>) {
  const userId = c.get('userId') as string;
  const row = await c.env.DB.prepare(`${SELECT} WHERE e.id = ?`)
    .bind(c.req.param('id'))
    .first<ExchangeRow>();
  return { userId, row };
}

// Owner accepts: makes the handoff code
exchangeRoutes.post('/:id/accept', async (c) => {
  const { userId, row } = await loadForAction(c);
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.owner_id !== userId) return c.json({ error: 'forbidden' }, 403);
  // Accept twice is allowed: it issues a fresh QR code when the old one ran out.
  if (row.status !== 'requested' && row.status !== 'accepted') {
    return c.json({ error: 'wrong_status' }, 409);
  }

  const listing = await c.env.DB.prepare(
    'SELECT status, deposit, lend_days FROM listings WHERE id = ?'
  )
    .bind(row.listing_id)
    .first<{ status: string; deposit: number | null; lend_days: number | null }>();
  // The book may be gone by now. A request for a deleted listing cannot be
  // accepted.
  if (!listing || listing.status === 'deleted') return c.json({ error: 'not_found' }, 404);

  const t = now();
  const deposit = row.type === 'lend' ? (listing?.deposit ?? null) : null;
  const dueAt =
    row.type === 'lend' && listing?.lend_days ? t + listing.lend_days * 24 * 3600 : null;

  await c.env.DB.prepare(
    `UPDATE exchanges SET status = 'accepted', qr_token = ?, handoff_code = ?, qr_expires_at = ?,
       deposit_amount = ?, due_at = ?, updated_at = ? WHERE id = ?`
  )
    .bind(crypto.randomUUID(), shortCode(), t + QR_TTL, deposit, dueAt, t, row.id)
    .run();

  await notify(c.env.DB, row.initiator_id, 'Request accepted', `“${row.listing_title}” is yours. Show your QR code at the meetup.`, {
    exchangeId: row.id,
  });

  const fresh = await c.env.DB.prepare(`${SELECT} WHERE e.id = ?`).bind(row.id).first<ExchangeRow>();
  const ratings = await ratingMap(c.env.DB, userId);
  return c.json({ exchange: serialize(fresh!, userId, ratings.get(row.id) ?? null) });
});

exchangeRoutes.post('/:id/decline', async (c) => {
  const { userId, row } = await loadForAction(c);
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.owner_id !== userId) return c.json({ error: 'forbidden' }, 403);
  if (row.status !== 'requested') return c.json({ error: 'wrong_status' }, 409);
  await c.env.DB.prepare("UPDATE exchanges SET status = 'declined', updated_at = ? WHERE id = ?")
    .bind(now(), row.id)
    .run();
  await notify(c.env.DB, row.initiator_id, 'Request declined', `The owner said no to “${row.listing_title}”.`, {
    exchangeId: row.id,
  });
  return c.json({ ok: true });
});

exchangeRoutes.post('/:id/cancel', async (c) => {
  const { userId, row } = await loadForAction(c);
  if (!row) return c.json({ error: 'not_found' }, 404);
  const isOwner = row.owner_id === userId;
  if (!isOwner && row.initiator_id !== userId) return c.json({ error: 'forbidden' }, 403);
  if (row.status !== 'requested' && row.status !== 'accepted') {
    return c.json({ error: 'wrong_status' }, 409);
  }

  // The owner can close an accepted deal only when it has gone stale: a loan
  // past its due date, or a sale with no handoff after a week. This stops a
  // book from staying booked forever when the other student goes quiet.
  if (isOwner) {
    const t = now();
    const stale =
      row.status === 'accepted' &&
      (row.type === 'lend'
        ? !!row.due_at && t > row.due_at
        : t > row.updated_at + 7 * 24 * 3600);
    if (!stale) return c.json({ error: 'too_early' }, 409);
  }

  await c.env.DB.prepare(
    "UPDATE exchanges SET status = 'cancelled', qr_token = NULL, handoff_code = NULL, qr_expires_at = NULL, updated_at = ? WHERE id = ?"
  )
    .bind(now(), row.id)
    .run();

  if (isOwner) {
    await notify(
      c.env.DB,
      row.initiator_id,
      'Handoff closed',
      `The owner closed the deal for “${row.listing_title}”.`,
      { exchangeId: row.id }
    );
  } else {
    await notify(c.env.DB, row.owner_id, 'Request cancelled', `“${row.listing_title}” is free again.`, {
      exchangeId: row.id,
    });
  }
  return c.json({ ok: true });
});

// The requester shows the code. The owner scans it and confirms the handoff.
// The requester can make a fresh code when the old one expired.
exchangeRoutes.post('/:id/refresh', async (c) => {
  const { userId, row } = await loadForAction(c);
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.initiator_id !== userId) return c.json({ error: 'forbidden' }, 403);
  if (row.status !== 'accepted') return c.json({ error: 'wrong_status' }, 409);

  const t = now();
  await c.env.DB.prepare(
    'UPDATE exchanges SET qr_token = ?, handoff_code = ?, qr_expires_at = ?, updated_at = ? WHERE id = ?'
  )
    .bind(crypto.randomUUID(), shortCode(), t + QR_TTL, t, row.id)
    .run();

  const fresh = await c.env.DB.prepare(`${SELECT} WHERE e.id = ?`).bind(row.id).first<ExchangeRow>();
  const ratings = await ratingMap(c.env.DB, userId);
  return c.json({ exchange: serialize(fresh!, userId, ratings.get(row.id) ?? null) });
});

exchangeRoutes.post('/:id/complete', async (c) => {
  const { userId, row } = await loadForAction(c);
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.owner_id !== userId) return c.json({ error: 'forbidden' }, 403);
  if (row.status !== 'accepted') return c.json({ error: 'wrong_status' }, 409);

  const body = await c.req.json().catch(() => null);
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  if (!token) return c.json({ error: 'invalid_code' }, 400);

  // A short code can be guessed, a long one cannot. Count every try first.
  const limit = await rateLimit(c.env.DB, 'handoff-try', `${userId}:${row.id}`, 10, 900);
  if (!limit.ok) return c.json({ error: 'too_many_requests' }, 429);

  // The owner may scan the QR (the long token) or type the short code.
  const typed = normalizeCode(token);
  const matchesToken = !!row.qr_token && safeEqual(token, row.qr_token);
  const matchesCode = !!row.handoff_code && typed.length === 6 && safeEqual(typed, row.handoff_code);
  if (!matchesToken && !matchesCode) return c.json({ error: 'invalid_code' }, 400);
  if ((row.qr_expires_at ?? 0) < now()) return c.json({ error: 'code_expired' }, 410);

  const t = now();
  await c.env.DB.prepare(
    `UPDATE exchanges SET status = 'completed', completed_at = ?, qr_token = NULL,
       handoff_code = NULL, qr_expires_at = NULL, updated_at = ? WHERE id = ?`
  )
    .bind(t, t, row.id)
    .run();
  // A sold book leaves the feed. A lent book waits for its return in Phase 3.
  await c.env.DB.prepare("UPDATE listings SET status = ?, updated_at = ? WHERE id = ?")
    .bind(row.type === 'buy' ? 'completed' : 'paused', t, row.listing_id)
    .run();

  await notify(c.env.DB, row.initiator_id, 'Handoff done', `Enjoy “${row.listing_title}”. Rate the other student.`, {
    exchangeId: row.id,
  });
  await notify(c.env.DB, row.owner_id, 'Handoff done', `“${row.listing_title}” is handed over. Rate the other student.`, {
    exchangeId: row.id,
  });

  return c.json({ ok: true, exchangeId: row.id });
});

// The borrower says the book went back. The lender still has to confirm.
exchangeRoutes.post('/:id/return-mark', async (c) => {
  const { userId, row } = await loadForAction(c);
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.initiator_id !== userId) return c.json({ error: 'forbidden' }, 403);
  if (row.type !== 'lend') return c.json({ error: 'not_a_loan' }, 400);
  if (row.status !== 'completed') return c.json({ error: 'wrong_status' }, 409);
  if (row.return_marked_at) return c.json({ error: 'already_returned' }, 409);

  const t = now();
  await c.env.DB.prepare('UPDATE exchanges SET return_marked_at = ?, updated_at = ? WHERE id = ?')
    .bind(t, t, row.id)
    .run();
  await notify(
    c.env.DB,
    row.owner_id,
    'Book on its way back',
    `“${row.listing_title}” is marked returned. Confirm when you have it.`,
    { exchangeId: row.id }
  );

  const fresh = await c.env.DB.prepare(`${SELECT} WHERE e.id = ?`).bind(row.id).first<ExchangeRow>();
  const ratings = await ratingMap(c.env.DB, userId);
  return c.json({ exchange: serialize(fresh!, userId, ratings.get(row.id) ?? null) });
});

// The lender confirms the book is back. The loan closes. The listing waits in
// "Paused" until the lender lists it again (POST /:id/relist).
exchangeRoutes.post('/:id/return', async (c) => {
  const { userId, row } = await loadForAction(c);
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.owner_id !== userId) return c.json({ error: 'forbidden' }, 403);
  if (row.type !== 'lend') return c.json({ error: 'not_a_loan' }, 400);
  if (row.status !== 'completed') return c.json({ error: 'wrong_status' }, 409);

  const t = now();
  await c.env.DB.prepare(
    "UPDATE exchanges SET status = 'returned', returned_at = ?, updated_at = ? WHERE id = ?"
  )
    .bind(t, t, row.id)
    .run();
  await c.env.DB.prepare("UPDATE listings SET status = 'paused', updated_at = ? WHERE id = ?")
    .bind(t, row.listing_id)
    .run();

  // Seven days late or more is a mark on the borrower's profile.
  if (row.due_at && t > row.due_at + 7 * 24 * 3600) {
    await c.env.DB.prepare('UPDATE users SET late_returns = late_returns + 1 WHERE id = ?')
      .bind(row.initiator_id)
      .run();
  }

  await notify(
    c.env.DB,
    row.initiator_id,
    'Return confirmed',
    `The owner has “${row.listing_title}” back. Rate the other student.`,
    { exchangeId: row.id }
  );

  const fresh = await c.env.DB.prepare(`${SELECT} WHERE e.id = ?`).bind(row.id).first<ExchangeRow>();
  const ratings = await ratingMap(c.env.DB, userId);
  return c.json({ exchange: serialize(fresh!, userId, ratings.get(row.id) ?? null) });
});

// The lender gets the book back and lends it again. Only the lender can do this,
// only after a confirmed return, and only when no other request is open.
exchangeRoutes.post('/:id/relist', async (c) => {
  const { userId, row } = await loadForAction(c);
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.owner_id !== userId) return c.json({ error: 'forbidden' }, 403);
  if (row.type !== 'lend') return c.json({ error: 'not_a_loan' }, 400);
  if (row.status !== 'returned') return c.json({ error: 'book_not_back' }, 409);

  const open = await c.env.DB.prepare(
    "SELECT id FROM exchanges WHERE listing_id = ? AND status IN ('requested','accepted')"
  )
    .bind(row.listing_id)
    .first<{ id: string }>();
  if (open) return c.json({ error: 'listing_busy' }, 409);

  await c.env.DB.prepare(
    "UPDATE listings SET status = 'active', updated_at = ? WHERE id = ? AND status != 'deleted'"
  )
    .bind(now(), row.listing_id)
    .run();

  const fresh = await c.env.DB.prepare(`${SELECT} WHERE e.id = ?`).bind(row.id).first<ExchangeRow>();
  const ratings = await ratingMap(c.env.DB, userId);
  return c.json({ exchange: serialize(fresh!, userId, ratings.get(row.id) ?? null) });
});

// One rating per side, only after the handoff
exchangeRoutes.post('/:id/rate', async (c) => {
  const { userId, row } = await loadForAction(c);
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.owner_id !== userId && row.initiator_id !== userId) {
    return c.json({ error: 'forbidden' }, 403);
  }
  if (row.status !== 'completed' && row.status !== 'returned') {
    return c.json({ error: 'not_completed' }, 409);
  }

  const body = await c.req.json().catch(() => null);
  const parsed = rateSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'invalid_rating' }, 400);

  const existing = await c.env.DB.prepare(
    'SELECT id FROM ratings WHERE exchange_id = ? AND rater_id = ?'
  )
    .bind(row.id, userId)
    .first<{ id: string }>();
  if (existing) return c.json({ error: 'already_rated' }, 409);

  const ratee = row.owner_id === userId ? row.initiator_id : row.owner_id;
  await c.env.DB.prepare(
    'INSERT INTO ratings (id, exchange_id, rater_id, ratee_id, stars, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(crypto.randomUUID(), row.id, userId, ratee, parsed.data.stars, parsed.data.comment ?? null, now())
    .run();

  const agg = await c.env.DB.prepare(
    'SELECT AVG(stars) AS avg, COUNT(*) AS n FROM ratings WHERE ratee_id = ?'
  )
    .bind(ratee)
    .first<{ avg: number | null; n: number }>();
  await c.env.DB.prepare('UPDATE users SET rating_avg = ?, rating_count = ? WHERE id = ?')
    .bind(agg?.avg ?? 0, agg?.n ?? 0, ratee)
    .run();

  return c.json({ ok: true, ratingAvg: agg?.avg ?? 0, ratingCount: agg?.n ?? 0 });
});

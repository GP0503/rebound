import { Hono } from 'hono';
import type { Env } from './env';
import { now } from './util';

type Vars = { userId: string };

// The lending record: every loan this student gave or took, with the dates that
// matter, and the numbers that come out of them.
interface LoanRow {
  id: string;
  owner_id: string;
  initiator_id: string;
  status: string;
  due_at: number | null;
  completed_at: number | null;
  return_marked_at: number | null;
  returned_at: number | null;
  created_at: number;
  listing_id: string;
  listing_title: string;
  listing_photos: string;
  owner_name: string | null;
  initiator_name: string | null;
  stars: number | null;
}

const DAY = 24 * 3600;

export const recordRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

recordRoutes.get('/', async (c) => {
  const userId = c.get('userId');
  const t = now();

  // Loans only. A sale is a handoff that ends at once, so it has no record.
  const rows = await c.env.DB.prepare(
    `SELECT e.*, l.title AS listing_title, l.photos AS listing_photos,
            o.name AS owner_name, i.name AS initiator_name,
            (SELECT stars FROM ratings r WHERE r.exchange_id = e.id AND r.rater_id = ?) AS stars
     FROM exchanges e
     JOIN listings l ON l.id = e.listing_id
     JOIN users o ON o.id = e.owner_id
     JOIN users i ON i.id = e.initiator_id
     WHERE e.type = 'lend' AND (e.owner_id = ? OR e.initiator_id = ?)
     ORDER BY e.created_at DESC LIMIT 100`
  )
    .bind(userId, userId, userId)
    .all<LoanRow>();

  let lent = 0;
  let borrowed = 0;
  let returnedOnTime = 0;
  let returnedLate = 0;
  let lateDays = 0;
  let active = 0;
  let overdue = 0;

  const loans = rows.results.map((r) => {
    const role = r.owner_id === userId ? 'lender' : 'borrower';
    const isReturned = r.status === 'returned';
    const isOut = r.status === 'accepted' || (r.status === 'completed' && !r.returned_at);
    const daysLate =
      isReturned && r.due_at && r.returned_at ? Math.max(0, Math.floor((r.returned_at - r.due_at) / DAY)) : 0;

    if (role === 'lender') lent += 1;
    else borrowed += 1;
    if (isReturned) {
      if (daysLate === 0) returnedOnTime += 1;
      else {
        returnedLate += 1;
        lateDays += daysLate;
      }
    }
    if (isOut) {
      active += 1;
      if (r.due_at && r.due_at < t) overdue += 1;
    }

    let photos: string[] = [];
    try {
      const parsed: unknown = JSON.parse(r.listing_photos);
      if (Array.isArray(parsed)) photos = parsed as string[];
    } catch {
      // A bad row must not break the record.
    }

    return {
      id: r.id,
      role,
      status: r.status,
      title: r.listing_title,
      listingId: r.listing_id,
      photos,
      partner: (role === 'lender' ? r.initiator_name : r.owner_name) ?? 'Student',
      dueAt: r.due_at,
      completedAt: r.completed_at,
      returnMarkedAt: r.return_marked_at,
      returnedAt: r.returned_at,
      daysLate,
      onTime: isReturned && daysLate === 0,
      overdue: isOut && !!r.due_at && r.due_at < t,
      starsGiven: r.stars,
      createdAt: r.created_at,
    };
  });

  const finished = returnedOnTime + returnedLate;
  const onTimeRate = finished ? Math.round((returnedOnTime / finished) * 100) : null;

  return c.json({
    stats: { lent, borrowed, active, overdue, returnedOnTime, returnedLate, lateDays, finished, onTimeRate },
    loans,
  });
});

// One student's public lending record, for another student who is deciding
// whether to lend to them. Names only. No email, no phone.
recordRoutes.get('/:userId', async (c) => {
  const target = c.req.param('userId');
  const viewerId = c.get('userId');

  const user = await c.env.DB.prepare(
    'SELECT id, name, branch, semester, rating_avg, rating_count, late_returns FROM users WHERE id = ?'
  )
    .bind(target)
    .first<{
      id: string;
      name: string | null;
      branch: string | null;
      semester: number | null;
      rating_avg: number;
      rating_count: number;
      late_returns: number;
    }>();
  if (!user || !user.name) return c.json({ error: 'not_found' }, 404);

  const lent = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM exchanges WHERE owner_id = ? AND type = 'lend' AND status = 'returned'"
  )
    .bind(target)
    .first<{ n: number }>();
  const borrowed = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM exchanges WHERE initiator_id = ? AND type = 'lend' AND status = 'returned'"
  )
    .bind(target)
    .first<{ n: number }>();

  const pair = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM exchanges
     WHERE type = 'lend' AND status IN ('requested','accepted','completed')
       AND ((owner_id = ? AND initiator_id = ?) OR (owner_id = ? AND initiator_id = ?))`
  )
    .bind(viewerId, target, target, viewerId)
    .first<{ n: number }>();

  return c.json({
    student: {
      id: user.id,
      name: user.name,
      branch: user.branch,
      semester: user.semester,
      ratingAvg: user.rating_avg,
      ratingCount: user.rating_count,
      lateReturns: user.late_returns ?? 0,
    },
    stats: { lent: lent?.n ?? 0, borrowed: borrowed?.n ?? 0 },
    hasOpenLoanWithMe: (pair?.n ?? 0) > 0,
  });
});

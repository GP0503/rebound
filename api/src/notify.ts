import { now } from './util';

// One row in the notifications table. Phase 4 will add a read route and push.
export async function notify(
  db: D1Database,
  userId: string,
  title: string,
  body: string,
  data: object = {},
  type = 'exchange'
) {
  await db
    .prepare(
      'INSERT INTO notifications (id, user_id, type, title, body, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(crypto.randomUUID(), userId, type, title, body, JSON.stringify(data), now())
    .run();
}

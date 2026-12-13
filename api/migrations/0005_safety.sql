-- Phase 5 — safety and small extras

-- Bump this number to end every session of one student (sign out everywhere).
ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;

-- How many times a listing page was opened by another student.
ALTER TABLE listings ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0;

-- One row per student per listing, so a refresh is not a new view.
CREATE TABLE listing_views (
  listing_id TEXT NOT NULL REFERENCES listings(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (listing_id, user_id)
);

-- A student's complaint about a listing or a student. No admin screen yet; the
-- rows wait for a moderator.
CREATE TABLE reports (
  id           TEXT PRIMARY KEY,
  reporter_id  TEXT NOT NULL REFERENCES users(id),
  target_type  TEXT NOT NULL CHECK (target_type IN ('listing','user')),
  target_id    TEXT NOT NULL,
  reason       TEXT NOT NULL CHECK (reason IN ('spam','wrong_details','offensive','scam','other')),
  note         TEXT,
  created_at   INTEGER NOT NULL,
  UNIQUE (reporter_id, target_type, target_id)
);
CREATE INDEX idx_reports_target ON reports(target_type, target_id);

-- One student hides another. Listings and requests from a blocked student stop
-- showing for the blocker, and the other way round.
CREATE TABLE blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id),
  blocked_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE INDEX idx_blocks_blocked ON blocks(blocked_id);

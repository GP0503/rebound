-- Security pass: OTP attempt counting and a small rate-limit table.

ALTER TABLE otp_codes ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;

-- One row per counted action. A limit is a COUNT over a time window.
CREATE TABLE rate_events (
  id         TEXT PRIMARY KEY,
  bucket     TEXT NOT NULL,   -- what was counted, e.g. 'otp-email'
  subject    TEXT NOT NULL,   -- who did it, e.g. the email or the IP
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_rate_events_lookup ON rate_events(bucket, subject, created_at);
CREATE INDEX idx_rate_events_time ON rate_events(created_at);

-- Phase 3: lending returns and due reminders.

-- The borrower says "I gave it back". The lender still has to confirm.
ALTER TABLE exchanges ADD COLUMN return_marked_at INTEGER;

-- Reminder stamps stop the job from sending the same reminder twice.
ALTER TABLE exchanges ADD COLUMN reminded_soon_at INTEGER;
ALTER TABLE exchanges ADD COLUMN reminded_today_at INTEGER;
ALTER TABLE exchanges ADD COLUMN reminded_overdue_at INTEGER;

-- How many books this student kept more than 7 days past the due date.
ALTER TABLE users ADD COLUMN late_returns INTEGER NOT NULL DEFAULT 0;

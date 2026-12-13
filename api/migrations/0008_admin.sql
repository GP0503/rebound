-- A moderator can pause one account. A paused student can open the app, but
-- every data call is refused until the pause is lifted.

ALTER TABLE users ADD COLUMN suspended_at INTEGER;

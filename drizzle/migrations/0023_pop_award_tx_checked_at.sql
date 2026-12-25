-- When the node was last asked about an award's saved transaction id.
--
-- An award whose grant may have been sent stays "pending" with its transaction id
-- until the node shows that transaction. The hourly check takes a bounded number of
-- such awards. This column lets it take the least recently checked first, so awards
-- that stay unknown move to the back of the line instead of being re-read every run
-- ahead of everything behind them (audit finding POP-006).
--
-- This file changes no award: it adds one empty column and one small index.

SET LOCAL lock_timeout = '15s';
--> statement-breakpoint
ALTER TABLE public.pop_awards ADD COLUMN IF NOT EXISTS tx_checked_at timestamptz;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pop_awards_settle_queue
  ON public.pop_awards (tx_checked_at NULLS FIRST, created_at, id)
  WHERE status = 'pending' AND tx_hash IS NOT NULL;

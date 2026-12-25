-- One transaction is one grant, so one transaction id may stand on one award only.
-- From here on the database refuses a second award with the same transaction id.
--
-- This file changes no award. If any transaction id is still on more than one
-- award it stops: which award keeps the id is a decision for a person, made and
-- reviewed row by row (as in 0021), never by a general rule.

SET LOCAL lock_timeout = '15s';
--> statement-breakpoint
LOCK TABLE public.pop_awards IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
DO $check$
DECLARE
  found text;
BEGIN
  SELECT string_agg(d.tx_hash, ', ') INTO found
  FROM (SELECT tx_hash FROM public.pop_awards WHERE tx_hash IS NOT NULL GROUP BY tx_hash HAVING count(*) > 1) d;
  IF found IS NOT NULL THEN
    RAISE EXCEPTION 'pop award transaction ids: still on more than one award, resolve these first: %', found;
  END IF;
END
$check$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS pop_awards_tx_hash_key ON public.pop_awards (tx_hash) WHERE tx_hash IS NOT NULL;

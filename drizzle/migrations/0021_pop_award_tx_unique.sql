-- One transaction is one grant, so one transaction id may stand on one award only.
--
-- 1. Awards whose recorded transaction does not exist on chain. Reconciled against
--    the issuer's complete history on 2026-12-25 (see docs/handoffs). The owner's
--    decision: early test awards, not to be recovered. The rows are kept; they stop
--    counting as sent, and the id that was recorded stays readable in the note.
--    "broadcast failed" at the start of the note is what keeps the catch-up from
--    ever sending them again.
UPDATE public.pop_awards
SET status = 'failed',
    error = 'broadcast failed: recorded transaction ' || tx_hash || ' is not on chain; written off by the owner 2026-12-25, not to be resent',
    tx_hash = NULL,
    sent_at = NULL
WHERE status = 'sent'
  AND tx_hash IN (
    '3e508a011a72f0b460a5b7f5992262a6140874649f75f99bf5659983946d5ab8',
    'a7b8c9ccf41ce7ca6bc7dd3ccdc0bda5690f0966504d3c952ed9a8c18e23c4bd',
    '2060af59ffa3e69c80369f1529037f475eadc27ec3ce7ccc551fe9dbdbbefa8b',
    '4a51fc03218cb2f3d4e85e45c820195a2e027f5f9c705fac5d302e7d039502dc'
  );
--> statement-breakpoint
-- 2. A transaction id recorded on more than one award. The earliest award keeps it.
--    Each later one keeps its row and is marked not delivered, with the same
--    never-resend note. Nothing is deleted.
UPDATE public.pop_awards a
SET status = 'failed',
    error = 'broadcast failed: transaction ' || a.tx_hash || ' was already recorded for an earlier award; this award was not delivered, not to be resent',
    tx_hash = NULL,
    sent_at = NULL
WHERE a.tx_hash IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.pop_awards b
    WHERE b.tx_hash = a.tx_hash
      AND (b.created_at, b.id) < (a.created_at, a.id)
  );
--> statement-breakpoint
-- 3. From here on the database refuses a second award with the same transaction id.
CREATE UNIQUE INDEX IF NOT EXISTS pop_awards_tx_hash_key ON public.pop_awards (tx_hash) WHERE tx_hash IS NOT NULL;

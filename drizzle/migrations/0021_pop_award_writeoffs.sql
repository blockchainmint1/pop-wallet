-- Writes off five POP awards that are marked sent but were never delivered.
--
-- Reconciled against the issuer's complete on-chain history on 2026-12-25 (see
-- docs/handoffs). The owner's decision: not to be recovered; the records are kept.
--
-- This file acts on exactly the rows listed below and on nothing else. It checks
-- that each is still exactly as it was reviewed, that no other award shares any of
-- their transaction ids, and that no other transaction id in the table is on more
-- than one award. If anything differs it stops, and because the whole file is one
-- transaction, nothing is changed. Each award's full record as it stood is copied
-- to pop_award_writeoffs before it is touched.
--
-- No other award is touched by this file, whatever the table holds.
--
-- The rows, as read from production by the owner on 2026-12-25:
--   four event sign-up awards of 10 POP from 25 and 26 June whose recorded
--   transaction does not exist on chain ("absent");
--   two store-sale awards of 1 POP, made four seconds apart on 5 December for two
--   different sales, that carry one transaction id. The grant on chain stays with
--   the earlier ("keep"); the later ("duplicate") was never delivered.

-- Nobody else may change awards while this is checked and applied. Readers are not blocked.
SET LOCAL lock_timeout = '15s';
--> statement-breakpoint
LOCK TABLE public.pop_awards IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.pop_award_writeoffs (
  award_id uuid PRIMARY KEY REFERENCES public.pop_awards(id),
  written_off_at timestamptz NOT NULL DEFAULT now(),
  decision text NOT NULL,
  -- The whole award row as it was immediately before the write-off.
  before jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE public.pop_award_writeoffs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.pop_award_writeoffs FROM anon, authenticated;
--> statement-breakpoint
GRANT ALL ON public.pop_award_writeoffs TO service_role;
--> statement-breakpoint
DO $writeoff$
DECLARE
  -- The approved set. "absent": the recorded transaction is not on chain.
  -- "duplicate": the transaction is on chain once and belongs to the "keep" award.
  -- "keep" is listed so that it is checked too; it is not changed.
  approved CONSTANT jsonb := $approved$[
    {"id": "f30e564c-0ea5-4b81-91ad-28c20efac547", "action": "absent",    "tx_hash": "3e508a011a72f0b460a5b7f5992262a6140874649f75f99bf5659983946d5ab8", "wallet_address": "Tqez7PQ4toutzfZTLeHrh6Sh8SsPkoxj5R", "amount": 10, "source": "event_signup", "source_id": "2bdd6a66-01ab-4f65-aada-0a86152a9ea9"},
    {"id": "29b17fa6-6a0e-4214-9302-d31c69ba9adb", "action": "absent",    "tx_hash": "a7b8c9ccf41ce7ca6bc7dd3ccdc0bda5690f0966504d3c952ed9a8c18e23c4bd", "wallet_address": "TqPJxWqrUc9nArogSfcByJ1HuhXpysoQoc", "amount": 10, "source": "event_signup", "source_id": "6c986274-ad4c-4217-a7c5-a228c78abf94"},
    {"id": "d91531ea-54bb-4469-a48d-870afce338eb", "action": "absent",    "tx_hash": "2060af59ffa3e69c80369f1529037f475eadc27ec3ce7ccc551fe9dbdbbefa8b", "wallet_address": "Tpmvp6fwnJaE7eC6qAnLq63X1riZzYHkDe", "amount": 10, "source": "event_signup", "source_id": "628552ab-4146-4374-b31e-8e05cabd5005"},
    {"id": "d06d6a33-49c1-47d8-98ca-fff48f7ecda8", "action": "absent",    "tx_hash": "4a51fc03218cb2f3d4e85e45c820195a2e027f5f9c705fac5d302e7d039502dc", "wallet_address": "TkoSHiKKhb9kUKDauFZJwXrnTSuHnV4SFS", "amount": 10, "source": "event_signup", "source_id": "dabeefa4-b795-4a7d-8629-86f9b1e41781"},
    {"id": "e629e01f-67d6-427a-ade2-f4727db5d063", "action": "keep",      "tx_hash": "58ac3b7c477c385ac0bbd2fb2d9fc6de4e59add6a5912c23812ffb668a541004", "wallet_address": "Tq8hR2XvCX7uqNBhypHrnvgPhrufXtCsUo", "amount": 1, "source": "nectarpay", "source_id": "591afab0-0061-4188-ab54-c893d4fc12fe"},
    {"id": "50ba3e5c-e982-431b-aaee-fe59a8a00487", "action": "duplicate", "tx_hash": "58ac3b7c477c385ac0bbd2fb2d9fc6de4e59add6a5912c23812ffb668a541004", "wallet_address": "Tq8hR2XvCX7uqNBhypHrnvgPhrufXtCsUo", "amount": 1, "source": "nectarpay", "source_id": "f763349b-be2d-4ef2-965d-56a0f98ce136"}
  ]$approved$;
  n integer;
  found text;
BEGIN
  IF (SELECT count(*) FROM jsonb_to_recordset(approved) AS a(id uuid, action text) WHERE a.action <> 'keep') <> 5
     OR (SELECT count(*) FROM jsonb_to_recordset(approved) AS a(id uuid, action text) WHERE a.action = 'keep') <> 1
     OR (SELECT count(DISTINCT a.id) FROM jsonb_to_recordset(approved) AS a(id uuid)) <> 6 THEN
    RAISE EXCEPTION 'pop award write-off: the approved list in this file is not five write-offs and one kept award';
  END IF;

  -- A second run. Everything this file does is already done: change nothing.
  SELECT count(*) INTO n
  FROM public.pop_award_writeoffs w
  JOIN jsonb_to_recordset(approved) AS a(id uuid, action text) ON a.id = w.award_id AND a.action <> 'keep';
  IF n = 5 AND (SELECT count(*) FROM public.pop_award_writeoffs) = 5 THEN
    SELECT count(*) INTO n
    FROM public.pop_awards p
    JOIN jsonb_to_recordset(approved) AS a(id uuid, action text) ON a.id = p.id AND a.action <> 'keep'
    WHERE p.status = 'failed' AND p.tx_hash IS NULL AND p.error LIKE 'broadcast failed:%written off by the owner 2026-12-25, not to be resent';
    IF n <> 5 THEN
      RAISE EXCEPTION 'pop award write-off: recorded as applied, but % of the 5 awards are no longer in the written-off state', 5 - n;
    END IF;
    RAISE NOTICE 'pop award write-off: already applied, nothing changed';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.pop_award_writeoffs) THEN
    RAISE EXCEPTION 'pop award write-off: pop_award_writeoffs holds rows this file did not expect';
  END IF;

  -- 1. Each listed award exists and is exactly as it was reviewed.
  SELECT count(*) INTO n
  FROM jsonb_to_recordset(approved) AS a(id uuid, action text, tx_hash text, wallet_address text, amount numeric, source text, source_id text)
  JOIN public.pop_awards p ON p.id = a.id
  WHERE p.status = 'sent'
    AND p.tx_hash = a.tx_hash
    AND p.wallet_address = a.wallet_address
    AND p.amount = a.amount
    AND p.source = a.source
    AND p.source_id IS NOT DISTINCT FROM a.source_id;
  IF n <> 6 THEN
    RAISE EXCEPTION 'pop award write-off: % of the 6 listed awards are missing or differ from what was reviewed', 6 - n;
  END IF;

  -- 2. No other award carries any of the listed transaction ids.
  SELECT string_agg(p.id::text, ', ') INTO found
  FROM public.pop_awards p
  WHERE p.tx_hash IN (SELECT a.tx_hash FROM jsonb_to_recordset(approved) AS a(tx_hash text))
    AND p.id NOT IN (SELECT a.id FROM jsonb_to_recordset(approved) AS a(id uuid));
  IF found IS NOT NULL THEN
    RAISE EXCEPTION 'pop award write-off: awards outside the reviewed list carry a listed transaction id: %', found;
  END IF;

  -- 3. No other transaction id is on more than one award. Such a pair has not been reviewed; it is not for this file to decide.
  SELECT string_agg(d.tx_hash, ', ') INTO found
  FROM (SELECT tx_hash FROM public.pop_awards WHERE tx_hash IS NOT NULL GROUP BY tx_hash HAVING count(*) > 1) d
  WHERE d.tx_hash NOT IN (SELECT a.tx_hash FROM jsonb_to_recordset(approved) AS a(tx_hash text));
  IF found IS NOT NULL THEN
    RAISE EXCEPTION 'pop award write-off: transaction ids outside the reviewed list are on more than one award: %', found;
  END IF;

  -- 4. Keep each award exactly as it stood.
  INSERT INTO public.pop_award_writeoffs (award_id, decision, before)
  SELECT p.id,
         CASE a.action WHEN 'absent' THEN 'recorded transaction not on chain' ELSE 'transaction belongs to an earlier award' END
           || '; written off by the owner 2026-12-25, not to be resent',
         to_jsonb(p)
  FROM public.pop_awards p
  JOIN jsonb_to_recordset(approved) AS a(id uuid, action text) ON a.id = p.id
  WHERE a.action <> 'keep';

  -- 5. Write them off. "broadcast failed" at the start of the note is what keeps the catch-up from ever sending them.
  UPDATE public.pop_awards p
  SET status = 'failed',
      error = CASE a.action
                WHEN 'absent' THEN 'broadcast failed: recorded transaction ' || p.tx_hash || ' is not on chain'
                ELSE 'broadcast failed: transaction ' || p.tx_hash || ' was already recorded for an earlier award; this award was not delivered'
              END || '; written off by the owner 2026-12-25, not to be resent',
      tx_hash = NULL,
      sent_at = NULL
  FROM jsonb_to_recordset(approved) AS a(id uuid, action text)
  WHERE a.id = p.id AND a.action <> 'keep';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 5 THEN
    RAISE EXCEPTION 'pop award write-off: expected to change 5 awards, changed %', n;
  END IF;
END
$writeoff$;

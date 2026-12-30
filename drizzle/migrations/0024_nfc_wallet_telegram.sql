-- The wallet-level Telegram link for tap-to-pay cards: one row per wallet address,
-- holding the one-time link code and, once linked, the Telegram chat that receives
-- alerts and approval requests for every card on that wallet.
--
-- Production already has this table. It was made through the previous host's tooling
-- on 27 Oct 2026 and no migration file was ever written for it, so a database built
-- from these files alone did not get it. This file records the table as production
-- has it (read from production on 30 Dec 2026).
--
-- On a database that already has the table, this file changes nothing: every statement
-- is conditional or repeats what is already so. It adds no index, policy or privilege
-- that production does not have. Row security stays on with no policy, so only the
-- server's own service role reads or writes rows.

SET LOCAL lock_timeout = '15s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.nfc_wallet_telegram (
  owner_address text NOT NULL,
  tg_code text,
  tg_chat_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT nfc_wallet_telegram_pkey PRIMARY KEY (owner_address)
);
--> statement-breakpoint
DO $$
BEGIN
  -- Only where it is off, so an existing table is not locked for nothing.
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.nfc_wallet_telegram'::regclass) THEN
    ALTER TABLE public.nfc_wallet_telegram ENABLE ROW LEVEL SECURITY;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.nfc_wallet_telegram'::regclass AND tgname = 'nfc_wallet_telegram_updated' AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER nfc_wallet_telegram_updated BEFORE UPDATE ON public.nfc_wallet_telegram
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END
$$;
--> statement-breakpoint
-- The seven privileges by name, as production holds them. Not ALL, which means more on newer Postgres.
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.nfc_wallet_telegram TO service_role;

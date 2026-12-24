-- Joining an earlier CryptoPOP account to an Honest Money membership needs
-- proof that the member owns that account's email: a one-time code, emailed.
-- Only the server reads or writes these rows; the code itself is never stored.
CREATE TABLE public.hme_link_confirmations (
  id uuid PRIMARY KEY,
  member_id text NOT NULL,
  user_id uuid NOT NULL,
  email text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX hme_link_confirmations_user_idx ON public.hme_link_confirmations(user_id, created_at);
CREATE INDEX hme_link_confirmations_member_idx ON public.hme_link_confirmations(member_id);
ALTER TABLE public.hme_link_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hme_link_confirmations FROM anon, authenticated;
GRANT ALL ON public.hme_link_confirmations TO service_role;

-- Counts one try at the code and returns the row, in a single step, so tries
-- made at the same moment cannot share a count. Returns nothing once the code
-- is used, expired, or has had five tries.
CREATE OR REPLACE FUNCTION public.hme_link_attempt(p_id uuid)
RETURNS SETOF public.hme_link_confirmations
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.hme_link_confirmations
     SET attempts = attempts + 1
   WHERE id = p_id AND used_at IS NULL AND expires_at > now() AND attempts < 5
  RETURNING *;
$$;
REVOKE ALL ON FUNCTION public.hme_link_attempt(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hme_link_attempt(uuid) TO service_role;

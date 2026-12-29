-- ============================================================================
-- Review follow-ups (2026-12-29) from docs/SECURITY-REDTEAM.md
--
--   1. Index for the send rate limit. enforce_note_insert() counts the author's
--      notes from the last hour on every insert; only (status, created_at) and
--      (recipient_id, delivered_at) were indexed, so that count was a seq scan.
--   2. Deterministic journal paging. get_my_journal() ordered by
--      delivered_at, created_at — both set from now(), which is the transaction
--      timestamp, so rows claimed in one transaction tie and OFFSET paging over
--      a non-total order can repeat or skip rows. n.id DESC is the tiebreaker.
--   3. schema_state() reports this migration (index + journal signature).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Index for the send rate-limit count
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_notes_author_created
  ON public.notes (author_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 2) Page the journal in a total order
-- ---------------------------------------------------------------------------
-- Same signature, return columns, clamp and grants as 20261103120000; only the
-- final ORDER BY tiebreaker is new.
CREATE OR REPLACE FUNCTION public.get_my_journal(
  p_limit  INTEGER DEFAULT 50,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  body TEXT,
  tag TEXT,
  delivered_at TIMESTAMPTZ,
  opened_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT n.id, n.body, n.tag, n.delivered_at, n.opened_at
  FROM public.notes n
  WHERE n.recipient_id = auth.uid()
    AND n.status = 'delivered'
  ORDER BY n.delivered_at DESC NULLS LAST, n.created_at DESC, n.id DESC
  LIMIT least(greatest(coalesce(p_limit, 50), 1), 100)
  OFFSET greatest(coalesce(p_offset, 0), 0);
$$;

REVOKE ALL ON FUNCTION public.get_my_journal(INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_journal(INTEGER, INTEGER) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3) Machine-readable schema state
-- ---------------------------------------------------------------------------
-- CREATE OR REPLACE keeps the existing grants (anon, authenticated,
-- service_role); they are restated below for clarity.
CREATE OR REPLACE FUNCTION public.schema_state()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'latest_expected', '20261229000000_index_and_journal_order',
    'migrations', jsonb_build_object(
      '20260401163617_initial_schema',
        to_regclass('public.notes') IS NOT NULL,
      '20261103090000_security_hardening',
        to_regprocedure('public.enforce_note_insert()') IS NOT NULL,
      '20261103101500_claim_cap_and_filter_fold',
        to_regprocedure('public.fold_for_filter(text)') IS NOT NULL
          AND to_regprocedure('public.reclaim_stale_notes(interval)') IS NOT NULL,
      '20261103120000_schema_state_and_page_journal',
        to_regprocedure('public.schema_state()') IS NOT NULL
          AND to_regprocedure('public.get_my_journal(integer,integer)') IS NOT NULL,
      '20261229000000_index_and_journal_order',
        to_regclass('public.idx_notes_author_created') IS NOT NULL
    )
  );
$$;

COMMENT ON FUNCTION public.schema_state() IS
  'Which migrations this project actually carries. Read by npm run preflight.';

REVOKE ALL ON FUNCTION public.schema_state() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.schema_state() TO anon, authenticated, service_role;

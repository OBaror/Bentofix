-- ================================================================
-- BentoScore Engine: score_history, transaction triggers, admin RPC
-- ================================================================

-- 1. score_history table (canonical history for all score changes)
CREATE TABLE IF NOT EXISTS public.score_history (
  id            uuid         DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id       uuid         NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  change_amount integer      NOT NULL,
  reason        text         NOT NULL,
  source        text         NOT NULL DEFAULT 'manual', -- 'transaction_paid'|'transaction_overdue'|'admin_override'|'manual'
  admin_id      uuid         REFERENCES public.profiles(id),
  created_at    timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_score_history_user_id    ON public.score_history(user_id);
CREATE INDEX IF NOT EXISTS idx_score_history_created_at ON public.score_history(created_at DESC);

ALTER TABLE public.score_history ENABLE ROW LEVEL SECURITY;

-- User can read their own history; admins can read all
DROP POLICY IF EXISTS "score_history_select_own_or_admin" ON public.score_history;
CREATE POLICY "score_history_select_own_or_admin"
  ON public.score_history FOR SELECT TO authenticated
  USING (
    user_id IN (
      SELECT id FROM public.profiles
      WHERE user_id = auth.uid() OR id::text = auth.uid()::text
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE (p.id::text = auth.uid()::text OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text)
        AND p.role_text IN ('admin', 'super_admin')
    )
  );

-- Security-definer functions bypass RLS on insert; restrict direct inserts to admins
DROP POLICY IF EXISTS "score_history_insert_admin" ON public.score_history;
CREATE POLICY "score_history_insert_admin"
  ON public.score_history FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE (p.id::text = auth.uid()::text OR coalesce(to_jsonb(p) ->> 'user_id', '') = auth.uid()::text)
        AND p.role_text IN ('admin', 'super_admin')
    )
  );

GRANT SELECT ON public.score_history TO authenticated;

-- ----------------------------------------------------------------
-- 2. Internal helper: update bento_score + append to score_history
--    SECURITY DEFINER so triggers can write without hitting RLS
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._adjust_bento_score(
  p_profile_id uuid,
  p_delta      integer,
  p_reason     text,
  p_source     text,
  p_admin_id   uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
  SET bento_score = GREATEST(0, LEAST(100, COALESCE(bento_score, 50) + p_delta))
  WHERE id = p_profile_id;

  INSERT INTO public.score_history(user_id, change_amount, reason, source, admin_id)
  VALUES (p_profile_id, p_delta, p_reason, p_source, p_admin_id);
END;
$$;

-- ----------------------------------------------------------------
-- 3. Trigger on transactions: paid on-time → +5, paid late → +2
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_transaction_bento_score()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_uid uuid;
  v_profile_id uuid;
  v_delta      integer;
  v_reason     text;
BEGIN
  -- Only react to status transitions that land on 'paid'
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
  IF NEW.status <> 'paid' THEN RETURN NEW; END IF;

  -- Resolve tenant uid from booking
  SELECT b.tenant_user_id INTO v_tenant_uid
  FROM public.bookings b
  WHERE b.id = NEW.booking_id;

  IF v_tenant_uid IS NULL THEN RETURN NEW; END IF;

  -- Resolve profile id (handles id vs user_id ambiguity)
  SELECT id INTO v_profile_id
  FROM public.profiles
  WHERE user_id = v_tenant_uid OR id::text = v_tenant_uid::text
  LIMIT 1;

  IF v_profile_id IS NULL THEN RETURN NEW; END IF;

  -- Award more points when paid before due_date
  IF NEW.paid_at IS NOT NULL AND (NEW.paid_at AT TIME ZONE 'UTC')::date <= NEW.due_date::date THEN
    v_delta  := 5;
    v_reason := 'Paiement effectué avant échéance';
  ELSE
    v_delta  := 2;
    v_reason := 'Paiement effectué (après échéance)';
  END IF;

  PERFORM public._adjust_bento_score(v_profile_id, v_delta, v_reason, 'transaction_paid');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transaction_bento_score ON public.transactions;
CREATE TRIGGER trg_transaction_bento_score
  AFTER UPDATE OF status ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_transaction_bento_score();

-- ----------------------------------------------------------------
-- 4. RPC: process overdue penalties (call from a cron or on-demand)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_overdue_bento_penalties()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count      integer := 0;
  v_tenant_uid uuid;
  v_profile_id uuid;
  r            record;
BEGIN
  FOR r IN
    SELECT t.id AS tx_id, t.booking_id
    FROM public.transactions t
    WHERE t.status = 'pending'
      AND t.due_date::date < current_date
      -- Do not penalise more than once per day per booking
      AND NOT EXISTS (
        SELECT 1
        FROM public.score_history sh
        JOIN public.bookings b ON b.id = t.booking_id
        JOIN public.profiles p ON (
          p.user_id = b.tenant_user_id OR p.id::text = b.tenant_user_id::text
        )
        WHERE sh.user_id = p.id
          AND sh.source = 'transaction_overdue'
          AND sh.created_at::date = current_date
      )
  LOOP
    BEGIN
      SELECT b.tenant_user_id INTO v_tenant_uid
      FROM public.bookings b WHERE b.id = r.booking_id;

      IF v_tenant_uid IS NULL THEN CONTINUE; END IF;

      SELECT id INTO v_profile_id
      FROM public.profiles
      WHERE user_id = v_tenant_uid OR id::text = v_tenant_uid::text
      LIMIT 1;

      IF v_profile_id IS NULL THEN CONTINUE; END IF;

      PERFORM public._adjust_bento_score(
        v_profile_id, -3,
        'Paiement en retard — échéance dépassée',
        'transaction_overdue'
      );
      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      CONTINUE;
    END;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.process_overdue_bento_penalties() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_overdue_bento_penalties() TO authenticated;

-- ----------------------------------------------------------------
-- 5. Admin override RPC (super_admin / admin only)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_override_bento_score(
  p_profile_id uuid,
  p_change     integer,
  p_reason     text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid       uuid := auth.uid();
  v_is_admin         boolean;
  v_admin_profile_id uuid;
  v_new_score        integer;
BEGIN
  SELECT EXISTS(
    SELECT 1 FROM public.profiles p
    WHERE (p.user_id = v_caller_uid OR p.id::text = v_caller_uid::text)
      AND p.role_text IN ('admin', 'super_admin')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs';
  END IF;

  SELECT id INTO v_admin_profile_id
  FROM public.profiles
  WHERE user_id = v_caller_uid OR id::text = v_caller_uid::text
  LIMIT 1;

  UPDATE public.profiles
  SET bento_score = GREATEST(0, LEAST(100, COALESCE(bento_score, 50) + p_change))
  WHERE id = p_profile_id
  RETURNING bento_score INTO v_new_score;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil introuvable : %', p_profile_id;
  END IF;

  INSERT INTO public.score_history(user_id, change_amount, reason, source, admin_id)
  VALUES (p_profile_id, p_change, p_reason, 'admin_override', v_admin_profile_id);

  RETURN json_build_object(
    'new_score', v_new_score,
    'change',    p_change,
    'reason',    p_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_override_bento_score(uuid, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_override_bento_score(uuid, integer, text) TO authenticated;

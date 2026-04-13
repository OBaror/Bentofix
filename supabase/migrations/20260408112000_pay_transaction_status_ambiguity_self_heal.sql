CREATE OR REPLACE FUNCTION public.pay_transaction(p_transaction_id uuid)
RETURNS TABLE (
  transaction_id uuid,
  status text,
  paid_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_booking_tenant uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT b.tenant_user_id INTO v_booking_tenant
  FROM public.transactions t
  JOIN public.bookings b ON b.id = t.booking_id
  WHERE t.id = p_transaction_id;

  IF v_booking_tenant IS NULL THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  IF v_booking_tenant <> v_uid
     AND NOT public.has_platform_role(v_uid, ARRAY['admin', 'super_admin']) THEN
    RAISE EXCEPTION 'Only tenant can pay this transaction';
  END IF;

  UPDATE public.transactions AS t
  SET status = 'paid',
      paid_at = now(),
      updated_at = now()
  WHERE t.id = p_transaction_id
  RETURNING t.id, t.status, t.paid_at
  INTO transaction_id, status, paid_at;

  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.pay_transaction(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pay_transaction(uuid) TO authenticated;
-- Recompute provider bento_score from provider_reviews (1-5 stars -> /100 scale)

CREATE OR REPLACE FUNCTION public.refresh_provider_bento_score(p_provider_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  avg_rating numeric;
  score_value integer;
BEGIN
  SELECT AVG(rating)::numeric
  INTO avg_rating
  FROM public.provider_reviews
  WHERE provider_id = p_provider_user_id;

  IF avg_rating IS NULL THEN
    RETURN;
  END IF;

  score_value := ROUND(avg_rating * 20);

  UPDATE public.profiles
  SET bento_score = score_value
  WHERE user_id = p_provider_user_id;

  IF NOT FOUND THEN
    UPDATE public.profiles
    SET bento_score = score_value
    WHERE id = p_provider_user_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_refresh_provider_bento_score()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.refresh_provider_bento_score(OLD.provider_id);
    RETURN OLD;
  END IF;

  PERFORM public.refresh_provider_bento_score(NEW.provider_id);

  IF TG_OP = 'UPDATE' AND NEW.provider_id IS DISTINCT FROM OLD.provider_id THEN
    PERFORM public.refresh_provider_bento_score(OLD.provider_id);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_provider_reviews_refresh_bento_score ON public.provider_reviews;
CREATE TRIGGER trg_provider_reviews_refresh_bento_score
AFTER INSERT OR UPDATE OR DELETE ON public.provider_reviews
FOR EACH ROW
EXECUTE FUNCTION public.trg_refresh_provider_bento_score();

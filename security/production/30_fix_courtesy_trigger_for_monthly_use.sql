BEGIN;
CREATE OR REPLACE FUNCTION public.guard_fixed_courtesy_finance()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE v_occurrence date;
BEGIN
  IF NEW.fixed_booking_id IS NULL THEN RETURN NEW; END IF;
  IF EXISTS(SELECT 1 FROM public.fixed_bookings f
     WHERE f.id=NEW.fixed_booking_id AND f.shop_id=NEW.shop_id AND f.complimentary) THEN
    RAISE EXCEPTION 'El turno fijo es cortesía y no se puede cobrar'
      USING ERRCODE='23514';
  END IF;
  -- NEW tiene un tipo de fila distinto por tabla. Evitar CASE:
  -- PostgreSQL puede resolver una columna inexistente incluso sin tomar esa rama.
  IF TG_TABLE_NAME='manual_charges' THEN
    v_occurrence:=NEW.fixed_occurrence_date;
  ELSE
    v_occurrence:=NEW.occurrence_date;
  END IF;
  IF v_occurrence IS NOT NULL AND EXISTS(
    SELECT 1 FROM public.fixed_courtesy_uses u
    WHERE u.shop_id=NEW.shop_id AND u.fixed_booking_id=NEW.fixed_booking_id
      AND u.occurrence_date=v_occurrence
  ) THEN
    RAISE EXCEPTION 'La fecha ya se completó como cortesía' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END;
$function$;
COMMIT;
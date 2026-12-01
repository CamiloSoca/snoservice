-- Volver al comportamiento previo de cobro. Solo después de conciliar abonados.
BEGIN;
CREATE OR REPLACE FUNCTION public.capture_completed_payment_method()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF OLD.status='confirmado' AND NEW.status='completado' THEN
    IF NEW.payment_method IS NULL OR NEW.payment_method NOT IN ('cash','transfer') THEN
      RAISE EXCEPTION 'Indicá efectivo o transferencia al completar' USING ERRCODE='23514';
    END IF;
    NEW.payment_confirmed_at:=clock_timestamp();
  END IF;
  RETURN NEW;
END;$function$;
COMMIT;
-- Evitar doble cobro del último corte pagado en un abono.
BEGIN;
CREATE OR REPLACE FUNCTION public.capture_completed_payment_method()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF OLD.status='confirmado' AND NEW.status='completado' THEN
    IF NEW.shop_id='11111111-1111-1111-1111-111111111113'::uuid AND
       EXISTS(SELECT 1 FROM public.fixed_monthly_uses mu
         WHERE mu.shop_id=NEW.shop_id AND mu.special_appointment_id=NEW.id) THEN
      -- La mensualidad ya se cobró. No marcar efectivo/transferencia ficticios.
      IF NEW.payment_method IS NOT NULL THEN
        RAISE EXCEPTION 'El corte abonado no lleva un cobro adicional' USING ERRCODE='23514';
      END IF;
      NEW.payment_confirmed_at:=NULL;
    ELSE
      IF NEW.payment_method IS NULL OR NEW.payment_method NOT IN ('cash','transfer') THEN
        RAISE EXCEPTION 'Indicá efectivo o transferencia al completar' USING ERRCODE='23514';
      END IF;
      NEW.payment_confirmed_at:=clock_timestamp();
    END IF;
  END IF;
  RETURN NEW;
END;$function$;
COMMIT;
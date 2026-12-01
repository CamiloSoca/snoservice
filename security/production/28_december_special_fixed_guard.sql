-- No producir cortes, cargos ni consumos ficticios de fijos en las jornadas.
-- El único uso mensual válido en la jornada es el enlazado a una cita real.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
CREATE FUNCTION public.guard_special_fixed_occurrence_13cut()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path TO pg_catalog,public
AS $fixed_special$
DECLARE v_date date;v_fixed uuid;
BEGIN
 IF TG_TABLE_NAME='fixed_monthly_uses' THEN
   IF NEW.special_appointment_id IS NOT NULL THEN RETURN NEW; END IF;
   v_date:=NEW.occurrence_date; v_fixed:=NEW.fixed_booking_id;
 ELSIF TG_TABLE_NAME='manual_charges' THEN
   v_date:=NEW.fixed_occurrence_date; v_fixed:=NEW.fixed_booking_id;
 ELSIF TG_TABLE_NAME='fixed_courtesy_uses' THEN
   v_date:=NEW.occurrence_date; v_fixed:=NEW.fixed_booking_id;
 ELSE RETURN NEW; END IF;
 IF v_fixed IS NOT NULL AND NEW.shop_id='11111111-1111-1111-1111-111111111113'::uuid AND
   v_date IN ('2026-12-23'::date,'2026-12-24'::date,
               '2026-12-30'::date,'2026-12-31'::date) AND
   EXISTS(SELECT 1 FROM public.special_booking_days d
     JOIN public.special_booking_activation a ON a.shop_id=d.shop_id
     WHERE d.shop_id=NEW.shop_id AND d.service_date=v_date
       AND d.published_at IS NOT NULL AND a.enabled) THEN
   RAISE EXCEPTION 'Agenda fija omitida en esta jornada especial'
     USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $fixed_special$;
REVOKE ALL ON FUNCTION public.guard_special_fixed_occurrence_13cut()
 FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_guard_special_fixed_uses BEFORE INSERT ON public.fixed_monthly_uses
 FOR EACH ROW EXECUTE FUNCTION public.guard_special_fixed_occurrence_13cut();
CREATE TRIGGER trg_guard_special_fixed_courtesy BEFORE INSERT ON public.fixed_courtesy_uses
 FOR EACH ROW EXECUTE FUNCTION public.guard_special_fixed_occurrence_13cut();
CREATE TRIGGER trg_guard_special_fixed_manual_charge BEFORE INSERT ON public.manual_charges
 FOR EACH ROW EXECUTE FUNCTION public.guard_special_fixed_occurrence_13cut();
COMMIT;

-- Adaptaciones acotadas a las jornadas especiales de 13 CUT.
-- Para días ordinarios, el cuerpo previo de las tres funciones se conserva.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
CREATE OR REPLACE FUNCTION public.validate_appointment_booking()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$;
DECLARE
  v_phone text;
  v_service public.services%ROWTYPE;
  v_barber public.barbers%ROWTYPE;
  v_schedule jsonb;
  v_rule jsonb;
  v_today date := (clock_timestamp() AT TIME ZONE 'America/Montevideo')::date;
  v_day date;
  v_start time;
  v_open time;
  v_close time;
  v_weekdays text[] := ARRAY['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
  v_months text[] := ARRAY['Ene','Feb','Mar','Abr','May','Jun',
                            'Jul','Ago','Sep','Oct','Nov','Dic'];
  v_keys text[] := ARRAY['domingo','lunes','martes','miercoles',
                          'jueves','viernes','sabado'];
  v_label text;
  v_special boolean := false;
  v_special_price numeric;
BEGIN
  IF NEW.status IS DISTINCT FROM 'confirmado' THEN
    RAISE EXCEPTION 'Una reserva nueva debe estar confirmada' USING ERRCODE='23514';
  END IF;
  IF NEW.shop_id IS NULL OR NEW.service_id IS NULL OR NEW.barber_id IS NULL THEN
    RAISE EXCEPTION 'Local, servicio y barbero son obligatorios' USING ERRCODE='23514';
  END IF;

  SELECT * INTO v_service FROM public.services
  WHERE id=NEW.service_id AND shop_id=NEW.shop_id AND active IS TRUE
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Servicio no disponible en este local' USING ERRCODE='23514';
  END IF;
  SELECT * INTO v_barber FROM public.barbers
  WHERE id=NEW.barber_id AND shop_id=NEW.shop_id AND active IS TRUE
  FOR SHARE;
  IF NOT FOUND OR
     (cardinality(v_barber.service_ids)>0 AND
      NOT NEW.service_id::text=ANY(v_barber.service_ids)) THEN
    RAISE EXCEPTION 'Barbero no disponible para este servicio' USING ERRCODE='23514';
  END IF;
  v_special := NEW.shop_id='11111111-1111-1111-1111-111111111113'::uuid AND
    public.booking_date_from_label(NEW.date_string) IN ('2026-12-23'::date,'2026-12-24'::date,'2026-12-30'::date,'2026-12-31'::date);
  IF v_special THEN
    IF current_setting('app.special_booking_insert',true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'La reserva especial requiere una operación autorizada' USING ERRCODE='23514';
    END IF;
    SELECT offer.quoted_price INTO v_special_price
    FROM public.read_special_booking_offer(NEW.shop_id,
      public.booking_date_from_label(NEW.date_string)) offer
    WHERE offer.barber_id=NEW.barber_id AND offer.service_id=NEW.service_id;
    IF NOT FOUND OR NEW.price_snapshot IS DISTINCT FROM v_special_price OR
       NEW.duration_minutes IS DISTINCT FROM v_service.duration_minutes THEN
      RAISE EXCEPTION 'Precio o duración especial no verificables' USING ERRCODE='23514';
    END IF;
  ELSE
  IF NEW.price_snapshot IS DISTINCT FROM v_service.price OR
     NEW.duration_minutes IS DISTINCT FROM v_service.duration_minutes OR
     v_service.price < 0 OR v_service.duration_minutes NOT BETWEEN 15 AND 720 THEN
    RAISE EXCEPTION 'Precio o duración no coinciden con el servicio' USING ERRCODE='23514';
  END IF;
  END IF;

  SELECT schedule INTO v_schedule FROM public.shops WHERE id=NEW.shop_id FOR SHARE;
  IF NOT FOUND OR v_schedule IS NULL THEN
    RAISE EXCEPTION 'Horario del local no disponible' USING ERRCODE='23514';
  END IF;
  IF NEW.time_slot !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Hora de reserva inválida' USING ERRCODE='23514';
  END IF;
  v_start := NEW.time_slot::time;
  FOR v_day IN SELECT (v_today + n)::date FROM generate_series(0,29) AS days(n) LOOP
    v_label := v_weekdays[EXTRACT(DOW FROM v_day)::int+1] || ' ' ||
      EXTRACT(DAY FROM v_day)::int || ' ' || v_months[EXTRACT(MONTH FROM v_day)::int];
    EXIT WHEN v_label=NEW.date_string;
  END LOOP;
  IF v_label IS DISTINCT FROM NEW.date_string THEN
    RAISE EXCEPTION 'Fecha fuera de la agenda de 30 días' USING ERRCODE='23514';
  END IF;
  IF (v_day + v_start) AT TIME ZONE 'America/Montevideo' <= clock_timestamp() THEN
    RAISE EXCEPTION 'El horario ya comenzó o pasó' USING ERRCODE='23514';
  END IF;
  IF v_special THEN
    SELECT w.opens_at,w.closes_at INTO v_open,v_close
    FROM public.special_booking_barbers w
    JOIN public.special_booking_days d USING(shop_id,service_date)
    JOIN public.special_booking_activation a ON a.shop_id=d.shop_id
    WHERE w.shop_id=NEW.shop_id AND w.service_date=v_day AND
          w.barber_id=NEW.barber_id AND d.published_at IS NOT NULL AND a.enabled;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Profesional sin horario especial publicado' USING ERRCODE='23514';
    END IF;
    IF v_start<v_open OR v_start>=v_close
       OR (extract(epoch FROM v_start)::int/60)%60<>0
       OR (extract(epoch FROM v_start)::int+NEW.duration_minutes*60 >
          extract(epoch FROM v_close)::int AND NOT
           (v_day IN ('2026-12-23'::date,'2026-12-30'::date)
           AND v_close='23:59'::time AND v_start='23:00'::time AND
           NEW.duration_minutes=60 AND NEW.service_id::text IN
            ('94455fac-f8c6-41de-9dbd-41de989fe771',
             'b160b6e7-6647-412b-bd81-53bde6d44604'))) THEN
      RAISE EXCEPTION 'Turno fuera del horario especial' USING ERRCODE='23514';
    END IF;
  ELSE
  v_rule := v_schedule -> v_keys[EXTRACT(DOW FROM v_day)::int+1];
  IF v_rule IS NULL OR v_rule->>'isOpen' IS DISTINCT FROM 'true' OR
     COALESCE(v_rule->>'openTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR
     COALESCE(v_rule->>'closeTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'El local está cerrado o el horario no es válido' USING ERRCODE='23514';
  END IF;
  v_open := (v_rule->>'openTime')::time;
  v_close := (v_rule->>'closeTime')::time;
  IF v_start<v_open OR v_start>=v_close OR
     v_start + v_service.duration_minutes * interval '1 minute'>
       v_close + (CASE WHEN v_service.duration_minutes<90
                        THEN interval '30 minutes' ELSE interval '0 minutes' END) OR
     (EXTRACT(EPOCH FROM (v_start-v_open))::int/60)%30<>0 THEN
    RAISE EXCEPTION 'El servicio no cabe en el horario comercial' USING ERRCODE='23514';
  END IF;
  END IF;

  IF length(btrim(NEW.client_name))<3 OR
     COALESCE(NEW.client_email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Nombre y correo válidos son obligatorios' USING ERRCODE='23514';
  END IF;

  v_phone := regexp_replace(COALESCE(NEW.client_phone,''), '\D','','g');
  IF v_phone !~ '^09[1-9][0-9]{6}$' OR
     substring(v_phone from 4 for 6) ~ '^([0-9])\1{5}$' OR
     substring(v_phone from 4 for 6) IN ('123456','654321','012345') THEN
    RAISE EXCEPTION 'Celular uruguayo inválido' USING ERRCODE='23514';
  END IF;
  NEW.client_phone := substring(v_phone from 1 for 3) || ' ' ||
                      substring(v_phone from 4 for 3) || ' ' ||
                      substring(v_phone from 7 for 3);
  IF EXISTS (SELECT 1 FROM public.appointments a
    WHERE a.shop_id=NEW.shop_id AND a.date_string=NEW.date_string
      AND regexp_replace(a.client_phone,'\D','','g')=v_phone
      AND a.status = 'confirmado') THEN
    RAISE EXCEPTION 'Este celular ya tiene un turno activo ese día' USING ERRCODE='23514';
  END IF;
  IF (SELECT count(*) FROM public.appointments a
      WHERE a.shop_id=NEW.shop_id AND a.created_at>clock_timestamp()-interval '1 minute')>=4 THEN
    RAISE EXCEPTION 'Demasiadas reservas recientes; intentá más tarde' USING ERRCODE='23514';
  END IF;
  -- El guard de solapamientos con advisory lock transaccional,
  -- no esta función, decide si el turno cabe antes de otro reservado.
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_weekly_bookings()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$;
DECLARE
 d date; k text;
 shop_schedule jsonb; own jsonb; shop_rule jsonb; worker_rule jsonb;
 opening time; closing time; a time; mins integer;
BEGIN
 IF NEW.status<>'confirmado' THEN RETURN NEW; END IF;
 -- Serializa fijos y comunes, para no aceptar operaciones concurrentes
 -- que se crucen antes de ver los datos confirmados.
 PERFORM pg_advisory_xact_lock(hashtextextended('13cut-fixed-oneway:' || NEW.shop_id::text,0));
 SELECT working_schedule INTO own FROM public.barbers WHERE id=NEW.barber_id AND shop_id=NEW.shop_id;
 d:=public.booking_date_from_label(NEW.date_string);
 IF d IS NULL THEN RETURN NEW; END IF; -- original booking validator rejects the date
 -- Excluir la agenda fija y el horario semanal SOLO en una reserva especial
 -- autorizada. El trigger principal comprueba oferta, fecha, precio y hora.
 IF NEW.shop_id='11111111-1111-1111-1111-111111111113'::uuid AND d IN ('2026-12-23'::date,'2026-12-24'::date,'2026-12-30'::date,'2026-12-31'::date) AND
    current_setting('app.special_booking_insert',true)='on' AND
    EXISTS(SELECT 1 FROM public.special_booking_days sd
      JOIN public.special_booking_activation sa ON sa.shop_id=sd.shop_id
      WHERE sd.shop_id=NEW.shop_id AND sd.service_date=d
        AND sd.published_at IS NOT NULL AND sa.enabled) THEN RETURN NEW; END IF;
 k:=(ARRAY['domingo','lunes','martes','miercoles','jueves','viernes','sabado'])[extract(dow from d)::integer+1];
 IF own IS NOT NULL THEN
   SELECT schedule INTO shop_schedule FROM public.shops WHERE id=NEW.shop_id;
   shop_rule:=shop_schedule->k;worker_rule:=own->k;
   IF worker_rule->>'isOpen' IS DISTINCT FROM 'true' OR shop_rule->>'isOpen' IS DISTINCT FROM 'true' THEN
     RAISE EXCEPTION 'Este barbero no atiende ese día' USING ERRCODE='23514';
   END IF;
   opening:=greatest((shop_rule->>'openTime')::time,(worker_rule->>'openTime')::time);
   closing:=least((shop_rule->>'closeTime')::time,(worker_rule->>'closeTime')::time);
   a:=NEW.time_slot::time;
   IF a<opening OR a>=closing OR a+NEW.duration_minutes*interval '1 minute'>
     closing+(CASE WHEN NEW.duration_minutes<90 THEN interval '30 minutes' ELSE interval '0 minutes' END) THEN
     RAISE EXCEPTION 'Fuera del horario del barbero' USING ERRCODE='23514';
   END IF;
 END IF;
 -- See recurrence data in the same transaction as the booking.
 IF EXISTS (
 SELECT 1 FROM public.fixed_bookings f
 WHERE f.shop_id=NEW.shop_id AND f.barber_id=NEW.barber_id AND f.active
 AND f.weekday=extract(dow from d)::integer
 AND d BETWEEN f.start_date AND COALESCE(f.end_date,'infinity'::date)
 AND d <> ALL(f.skipped_dates)
 AND public.booking_conflicts_one_way(
   NEW.time_slot,NEW.duration_minutes,f.time_slot,f.duration_minutes
 )
 ) THEN
   RAISE EXCEPTION 'Horario reservado para un cliente de agenda fija' USING ERRCODE='23505';
 END IF;
 RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.snapshot_completed_appointment_finances()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$;
DECLARE
  v_owner boolean;
  v_rate numeric;
  v_register uuid;
  v_amount numeric;
BEGIN
  IF NEW.status = 'completado' THEN
    IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'completado' THEN
      SELECT b.is_owner, b.commission_rate INTO v_owner, v_rate
      FROM public.barbers b WHERE b.id = NEW.barber_id AND b.shop_id = NEW.shop_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Barbero inexistente en este negocio' USING ERRCODE='23514';
      END IF;
      SELECT c.id INTO v_register
      FROM public.cash_registers c
      WHERE c.shop_id=NEW.shop_id AND c.status='abierta'
      ORDER BY c.opened_at DESC LIMIT 1;
      IF v_register IS NULL THEN
        RAISE EXCEPTION 'Abrí la caja antes de completar turnos' USING ERRCODE='23514';
      END IF;
      v_amount := NEW.price_snapshot;
      -- El pago mensual ya está contabilizado: el uso no suma nueva venta.
      IF EXISTS(SELECT 1 FROM public.fixed_monthly_uses used
        WHERE used.special_appointment_id=NEW.id AND used.shop_id=NEW.shop_id) THEN
        v_amount:=0;
        NEW.final_price:=0;
      END IF;
      IF v_amount IS NULL OR v_amount < 0 OR v_rate NOT BETWEEN 0 AND 100 THEN
        RAISE EXCEPTION 'Precio o comisión fuera de rango' USING ERRCODE='23514';
      END IF;
      NEW.completed_at := now();
      NEW.completed_cash_register_id := v_register;
      NEW.commission_rate_snapshot := CASE WHEN v_owner THEN 0 ELSE v_rate END;
      NEW.barber_earnings_snapshot := round(v_amount * NEW.commission_rate_snapshot / 100, 2);
      NEW.business_earnings_snapshot := v_amount - NEW.barber_earnings_snapshot;
    ELSIF NEW.price_snapshot IS DISTINCT FROM OLD.price_snapshot
       OR NEW.barber_id IS DISTINCT FROM OLD.barber_id
       OR NEW.shop_id IS DISTINCT FROM OLD.shop_id
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
       OR NEW.commission_rate_snapshot IS DISTINCT FROM OLD.commission_rate_snapshot
       OR NEW.barber_earnings_snapshot IS DISTINCT FROM OLD.barber_earnings_snapshot
       OR NEW.business_earnings_snapshot IS DISTINCT FROM OLD.business_earnings_snapshot
       OR NEW.completed_cash_register_id IS DISTINCT FROM OLD.completed_cash_register_id THEN
      RAISE EXCEPTION 'El cierre económico del turno completado es inmutable' USING ERRCODE='23514';
    END IF;
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'completado' THEN
    IF EXISTS (SELECT 1 FROM public.cash_registers c
      WHERE c.id=OLD.completed_cash_register_id AND c.status='cerrada') THEN
      RAISE EXCEPTION 'No se puede revertir un turno de una caja cerrada' USING ERRCODE='23514';
    END IF;
    NEW.completed_at := NULL;
    NEW.commission_rate_snapshot := NULL;
    NEW.barber_earnings_snapshot := NULL;
    NEW.business_earnings_snapshot := NULL;
    NEW.completed_cash_register_id := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

COMMIT;

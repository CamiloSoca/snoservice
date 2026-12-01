-- Excepción a la ventana de 30 días para mostrar el 31/12 desde el 1.º.
-- Sólo se amplía la fecha especial de 2026, manteniendo el límite común.
BEGIN;
SET LOCAL lock_timeout = '5s';
-- Ajustar primero el resolvedor de fechas y la validación SQL de reservas.
CREATE OR REPLACE FUNCTION public.booking_date_from_label(lbl text)
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT d::date FROM generate_series(
  (now() AT TIME ZONE 'America/Montevideo')::date,
  (now() AT TIME ZONE 'America/Montevideo')::date+44, '1 day'::interval
 ) g(d) WHERE public.booking_display_label(d::date)=lbl
 AND (d::date <= (now() AT TIME ZONE 'America/Montevideo')::date+29
      OR d::date = date '2026-12-31') LIMIT 1;
$function$;
CREATE OR REPLACE FUNCTION public.validate_appointment_booking()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
  -- Respetar 30 días habituales, con excepción puntual para el 31/12/2026.
  v_day := public.booking_date_from_label(NEW.date_string);
  IF v_day IS NULL THEN
    RAISE EXCEPTION 'Fecha fuera de la agenda permitida' USING ERRCODE='23514';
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

CREATE OR REPLACE FUNCTION public.create_special_booking_13cut(p_shop_id uuid, p_service_date date, p_service_id uuid, p_barber_id uuid, p_time_slot text, p_client_name text, p_client_phone text, p_client_email text, p_client_notes text DEFAULT ''::text)
 RETURNS TABLE(id uuid, code text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
 v_price numeric;
 v_minutes integer;
 v_open time;
 v_close time;
 v_start integer;
 v_last integer;
 v_row public.appointments%ROWTYPE;
 v_label text;
 v_today date:=(clock_timestamp() AT TIME ZONE 'America/Montevideo')::date;
BEGIN
 IF p_shop_id IS DISTINCT FROM '11111111-1111-1111-1111-111111111113'::uuid OR
   p_service_date NOT IN ('2026-12-23'::date,'2026-12-24'::date,
                          '2026-12-30'::date,'2026-12-31'::date) OR
   p_service_date<v_today OR (p_service_date>=v_today+30 AND p_service_date<>date '2026-12-31') OR
   p_service_date>=v_today+45 OR
   p_client_name IS NULL OR p_client_email IS NULL OR p_client_phone IS NULL OR
   p_time_slot !~ '^([01][0-9]|2[0-3]):00$' THEN
   RAISE EXCEPTION 'Solicitud de jornada especial inválida' USING ERRCODE='23514';
 END IF;
 SELECT offer.quoted_price,offer.duration_minutes,offer.opens_at,offer.closes_at
 INTO v_price,v_minutes,v_open,v_close
 FROM public.read_special_booking_offer(p_shop_id,p_service_date) offer
 WHERE offer.service_id=p_service_id AND offer.barber_id=p_barber_id;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'Servicio o profesional no publicado para esa jornada' USING ERRCODE='23514';
 END IF;
 v_start:=substring(p_time_slot,1,2)::integer*60;
 v_last:=extract(epoch FROM v_close)::integer/60;
 IF v_start<extract(epoch FROM v_open)::integer/60 OR v_start>=v_last OR
   (v_start+v_minutes>v_last AND NOT (
     p_service_date IN ('2026-12-23'::date,'2026-12-30'::date)
     AND p_time_slot='23:00' AND v_minutes=60 AND v_close='23:59'::time
     AND p_service_id::text IN ('94455fac-f8c6-41de-9dbd-41de989fe771',
       'b160b6e7-6647-412b-bd81-53bde6d44604'))) THEN
   RAISE EXCEPTION 'Servicio fuera del horario especial' USING ERRCODE='23514';
 END IF;
 v_label:=public.booking_display_label(p_service_date);
 -- Lock compatible con guard_barbershop_booking_flex existente.
 PERFORM pg_advisory_xact_lock(hashtextextended(
   p_shop_id::text||':'||p_barber_id::text||':'||v_label,0));
 -- Habilitación local a ESTA transacción: nunca persistir en conexión.
 PERFORM set_config('app.special_booking_insert','on',true);
 INSERT INTO public.appointments(shop_id,code,service_id,barber_id,date_string,
 time_slot,duration_minutes,client_name,client_phone,client_email,client_notes,
 price_snapshot,status)
 VALUES(p_shop_id,'13C-'||upper(substr(md5(gen_random_uuid()::text),1,16)),
 p_service_id,p_barber_id,v_label,p_time_slot,v_minutes,
 p_client_name,p_client_phone,p_client_email,p_client_notes,v_price,'confirmado')
 RETURNING * INTO v_row;
 INSERT INTO public.special_booking_snapshots(appointment_id,shop_id,service_date,
 service_id,quoted_price,request_id,request_fingerprint)
 VALUES(v_row.id,p_shop_id,p_service_date,p_service_id,v_price,gen_random_uuid(),
 sha256(convert_to(p_shop_id::text||'|'||v_row.code||'|'||p_client_email,'UTF8')));
 RETURN QUERY SELECT v_row.id,v_row.code,v_row.created_at;
END $function$;

COMMIT;

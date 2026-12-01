-- Nuevas operaciones transaccionales limitadas a jornadas 2026 de 13 CUT.
-- Un cliente público NO puede canjear abonos: ese flujo requiere sesión
-- de administración/barbero y verificación presencial de identidad.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE FUNCTION public.create_special_booking_13cut(
 p_shop_id uuid,p_service_date date,p_service_id uuid,p_barber_id uuid,
 p_time_slot text,p_client_name text,p_client_phone text,p_client_email text,
 p_client_notes text DEFAULT '')
RETURNS TABLE(id uuid,code text,created_at timestamptz)
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog,public
AS $special_create$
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
   p_service_date<v_today OR p_service_date>=v_today+30 OR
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
END $special_create$;
REVOKE ALL ON FUNCTION public.create_special_booking_13cut(uuid,date,uuid,uuid,text,text,text,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_special_booking_13cut(uuid,date,uuid,uuid,text,text,text,text,text)
 TO service_role;

CREATE FUNCTION public.complete_special_monthly_booking_13cut(
 p_shop_id uuid,p_appointment_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog,public
AS $special_monthly$
DECLARE
 v_apt public.appointments%ROWTYPE;
 v_date date;
 v_fixed public.fixed_bookings%ROWTYPE;
 v_period public.fixed_monthly_periods%ROWTYPE;
 v_matches integer;
 v_used integer;
 v_use uuid;
BEGIN
 IF p_shop_id IS DISTINCT FROM '11111111-1111-1111-1111-111111111113'::uuid OR p_appointment_id IS NULL THEN
   RAISE EXCEPTION 'Solicitud de abono inválida' USING ERRCODE='23514';
 END IF;
 SELECT * INTO v_apt FROM public.appointments
 WHERE id=p_appointment_id AND shop_id=p_shop_id AND status='confirmado' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Turno inexistente o ya atendido' USING ERRCODE='23505'; END IF;
 SELECT s.service_date INTO v_date FROM public.special_booking_snapshots s
 WHERE s.appointment_id=v_apt.id AND s.shop_id=p_shop_id;
 IF NOT FOUND OR v_date NOT IN ('2026-12-23'::date,'2026-12-24'::date,
                               '2026-12-30'::date,'2026-12-31'::date) THEN
   RAISE EXCEPTION 'Este turno no corresponde a jornada especial' USING ERRCODE='23514';
 END IF;
 IF v_date>(clock_timestamp() AT TIME ZONE 'America/Montevideo')::date OR
   (v_date=(clock_timestamp() AT TIME ZONE 'America/Montevideo')::date
   AND v_apt.time_slot::time>(clock_timestamp() AT TIME ZONE 'America/Montevideo')::time) THEN
   RAISE EXCEPTION 'No se puede completar un turno futuro' USING ERRCODE='23514';
 END IF;
 -- Verificación de coincidencia no sustituye comprobar presencialmente
 -- al titular. El endpoint SÓLO admite sesión privilegiada y confirmación.
 SELECT count(*) INTO v_matches FROM public.fixed_bookings f
 JOIN public.fixed_monthly_plans p ON p.fixed_booking_id=f.id AND p.shop_id=f.shop_id
 WHERE f.shop_id=p_shop_id AND f.barber_id=v_apt.barber_id
 AND f.service_id=v_apt.service_id AND f.active AND NOT f.complimentary AND p.active
 AND lower(trim(f.client_email))=lower(trim(v_apt.client_email))
 AND regexp_replace(coalesce(f.client_phone,''),'[^0-9]','','g') =
     regexp_replace(coalesce(v_apt.client_phone,''),'[^0-9]','','g');
 IF v_matches<>1 THEN
   RAISE EXCEPTION 'No se identificó un único titular con este abono y servicio'
     USING ERRCODE='23514';
 END IF;
 SELECT f.* INTO v_fixed FROM public.fixed_bookings f
 JOIN public.fixed_monthly_plans p ON p.fixed_booking_id=f.id AND p.shop_id=f.shop_id
 WHERE f.shop_id=p_shop_id AND f.barber_id=v_apt.barber_id AND f.service_id=v_apt.service_id
 AND f.active AND NOT f.complimentary AND p.active
 AND lower(trim(f.client_email))=lower(trim(v_apt.client_email))
 AND regexp_replace(coalesce(f.client_phone,''),'[^0-9]','','g') =
     regexp_replace(coalesce(v_apt.client_phone,''),'[^0-9]','','g')
 FOR UPDATE OF f;
 SELECT * INTO v_period FROM public.fixed_monthly_periods
 WHERE shop_id=p_shop_id AND fixed_booking_id=v_fixed.id
 AND period_month=date_trunc('month',v_date)::date AND paid_at IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'No existe mensualidad pagada para esta fecha' USING ERRCODE='23514';
 END IF;
 SELECT count(*) INTO v_used FROM public.fixed_monthly_uses WHERE period_id=v_period.id;
 IF v_used>=v_period.included_cuts THEN
   RAISE EXCEPTION 'La mensualidad ya no tiene cortes disponibles' USING ERRCODE='23514';
 END IF;
 -- La caja se exige igual que en los turnos ordinarios para una transición
 -- consistente; el importe efectivo de este uso será CERO.
 PERFORM public.cash_register_for_finance(p_shop_id);
 INSERT INTO public.fixed_monthly_uses(shop_id,fixed_booking_id,period_id,
 occurrence_date,commission_rate_snapshot,barber_earnings_snapshot,special_appointment_id)
 VALUES(p_shop_id,v_fixed.id,v_period.id,v_date,0,0,v_apt.id)
 RETURNING id INTO v_use;
 UPDATE public.appointments SET status='completado',payment_method=NULL
 WHERE id=v_apt.id AND status='confirmado';
 IF NOT FOUND THEN RAISE EXCEPTION 'No se completó la reserva' USING ERRCODE='23505'; END IF;
 RETURN v_use;
END $special_monthly$;
REVOKE ALL ON FUNCTION public.complete_special_monthly_booking_13cut(uuid,uuid)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.complete_special_monthly_booking_13cut(uuid,uuid) TO service_role;
CREATE FUNCTION public.configure_special_day_13cut(
 p_shop_id uuid,p_service_date date,p_windows jsonb,p_publish boolean)
RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog,public
AS $configure_special$
DECLARE v_item jsonb;v_id uuid;v_open time;v_close time;v_count integer;
BEGIN
 IF p_shop_id IS DISTINCT FROM '11111111-1111-1111-1111-111111111113'::uuid OR
   p_service_date NOT IN ('2026-12-24'::date,'2026-12-31'::date) OR
   p_windows IS NULL OR jsonb_typeof(p_windows)<>'array' OR
   jsonb_array_length(p_windows)>4 OR p_publish IS NULL THEN
   RAISE EXCEPTION 'Configuración de jornada inválida' USING ERRCODE='23514';
 END IF;
 PERFORM 1 FROM public.special_booking_days
   WHERE shop_id=p_shop_id AND service_date=p_service_date FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Jornada especial inexistente' USING ERRCODE='23514'; END IF;
 -- Los cambios de horario de una fecha ya reservada requieren atención manual.
 IF EXISTS(SELECT 1 FROM public.appointments a WHERE a.shop_id=p_shop_id AND
   a.date_string=public.booking_display_label(p_service_date)
   AND a.status IS DISTINCT FROM 'cancelado') THEN
   RAISE EXCEPTION 'Hay reservas activas; no modificar esta jornada' USING ERRCODE='23514';
 END IF;
 DELETE FROM public.special_booking_barbers
   WHERE shop_id=p_shop_id AND service_date=p_service_date;
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_windows) LOOP
   IF v_item->>'barberId' IS NULL OR
      (v_item->>'opensAt') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR
      (v_item->>'closesAt') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
     RAISE EXCEPTION 'Profesional u horario inválido' USING ERRCODE='23514';
   END IF;
   v_id:=(v_item->>'barberId')::uuid;
   v_open:=(v_item->>'opensAt')::time;
   v_close:=(v_item->>'closesAt')::time;
   IF v_open<'07:00'::time OR v_close>'17:00'::time OR
      extract(epoch FROM v_close)-extract(epoch FROM v_open)<3600 OR
      NOT EXISTS(SELECT 1 FROM public.barbers b WHERE b.shop_id=p_shop_id
          AND b.id=v_id AND b.active IS TRUE) THEN
      RAISE EXCEPTION 'Horario o profesional no autorizado' USING ERRCODE='23514';
   END IF;
   INSERT INTO public.special_booking_barbers
    (shop_id,service_date,barber_id,opens_at,closes_at)
    VALUES(p_shop_id,p_service_date,v_id,v_open,v_close);
 END LOOP;
 SELECT count(*) INTO v_count FROM public.special_booking_barbers
   WHERE shop_id=p_shop_id AND service_date=p_service_date;
 IF p_publish AND v_count<1 THEN
   RAISE EXCEPTION 'Configurá al menos un profesional para publicar' USING ERRCODE='23514';
 END IF;
 UPDATE public.special_booking_days SET
   published_at=CASE WHEN p_publish THEN clock_timestamp() ELSE NULL END
   WHERE shop_id=p_shop_id AND service_date=p_service_date;
 RETURN true;
END $configure_special$;
REVOKE ALL ON FUNCTION public.configure_special_day_13cut(uuid,date,jsonb,boolean)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.configure_special_day_13cut(uuid,date,jsonb,boolean)
 TO service_role;

COMMIT;

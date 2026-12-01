-- Excepción a la ventana de 30 días para mostrar el 31/12 desde el 1.º.
-- Sólo se amplía la fecha especial de 2026, manteniendo el límite común.
BEGIN;
SET LOCAL lock_timeout = '5s';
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

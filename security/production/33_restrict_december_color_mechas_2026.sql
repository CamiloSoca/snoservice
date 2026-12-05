-- Aplicada en producción 2026-12-05: restrict_13cut_colors_mechas_december_2026.
-- No modificar ni borrar reservas existentes, sus snapshots ni las filas de
-- special_booking_services: snapshots contiene una FK a esa configuración.
-- Se filtran sólo NUEVAS ofertas, y se protegen inserciones directas.
CREATE OR REPLACE FUNCTION public.read_special_booking_offer(p_shop_id uuid, p_date date)
 RETURNS TABLE(barber_id uuid, service_id uuid, opens_at time without time zone, closes_at time without time zone, quoted_price numeric, duration_minutes integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT b.id, s.id, w.opens_at, w.closes_at,
        coalesce(r.price_override,s.price),s.duration_minutes
 FROM public.special_booking_days d
 JOIN public.special_booking_activation a USING (shop_id)
 JOIN public.special_booking_barbers w USING (shop_id,service_date)
 JOIN public.barbers b ON b.id=w.barber_id AND b.shop_id=d.shop_id AND b.active IS TRUE
 JOIN public.special_booking_services r ON r.shop_id=d.shop_id AND r.service_date=d.service_date
 JOIN public.services s ON s.id=r.service_id AND s.shop_id=d.shop_id AND s.active IS TRUE
 WHERE d.shop_id=p_shop_id AND d.service_date=p_date AND d.published_at IS NOT NULL
   AND a.contract_version=1 AND a.enabled
   AND (coalesce(cardinality(b.service_ids),0)=0 OR s.id::text=ANY(b.service_ids))
   AND s.duration_minutes BETWEEN 15 AND 720
   -- Se conservan los registros originales de special_booking_services
   -- porque los snapshots históricos los referencian mediante una FK.
   AND NOT (
     d.shop_id='11111111-1111-1111-1111-111111111113'::uuid
     AND d.service_date IN (date '2026-12-23',date '2026-12-24',
                            date '2026-12-30',date '2026-12-31')
     AND s.id IN ('be6f9b84-4618-43f4-b45f-5e6533b4e46c'::uuid,
                  'b1c46868-ca43-49ff-a6a2-3f300799015d'::uuid)
   )
   AND (
     ceil(extract(epoch FROM w.opens_at)/3600)*3600+s.duration_minutes*60
       <=extract(epoch FROM w.closes_at)
     OR (
       d.service_date IN (date '2026-12-23',date '2026-12-30')
       AND w.opens_at<=time '23:00'
       AND w.closes_at=time '23:59'
       AND s.duration_minutes=60
       AND r.category IN ('cut','cut_and_beard')
     )
   )
   AND coalesce(r.price_override,s.price)>=0
   AND coalesce(r.price_override,s.price)<'Infinity'::numeric;
$function$

CREATE OR REPLACE FUNCTION public.guard_13cut_special_color_booking()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
 IF TG_OP='UPDATE' AND
    ROW(new.shop_id,new.service_id,new.date_string) IS NOT DISTINCT FROM
    ROW(old.shop_id,old.service_id,old.date_string)
 THEN
   RETURN new;
 END IF;
 IF new.shop_id='11111111-1111-1111-1111-111111111113'::uuid
    AND new.service_id IN ('be6f9b84-4618-43f4-b45f-5e6533b4e46c'::uuid,
                           'b1c46868-ca43-49ff-a6a2-3f300799015d'::uuid)
    AND public.booking_date_from_label(new.date_string) IN
          (date '2026-12-23',date '2026-12-24',
           date '2026-12-30',date '2026-12-31')
 THEN
   RAISE EXCEPTION 'No se admiten nuevas reservas de mechas ni color en jornadas especiales'
     USING ERRCODE='23514';
 END IF;
 RETURN new;
END $function$

DROP TRIGGER IF EXISTS trg_guard_13cut_special_color_booking ON public.appointments;
CREATE TRIGGER trg_guard_13cut_special_color_booking
BEFORE INSERT OR UPDATE OF shop_id,service_id,date_string ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.guard_13cut_special_color_booking();

REVOKE EXECUTE ON FUNCTION public.guard_13cut_special_color_booking()
FROM public,anon,authenticated;

-- Aplicada en producción 2026-12-05.
-- Separar la comparación con OLD para no acceder a OLD durante INSERT.
-- No cambia reservas existentes; sólo fortalece la validación de entradas nuevas.
CREATE OR REPLACE FUNCTION public.guard_13cut_special_color_booking()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public'
AS $guard$
BEGIN
 IF TG_OP='UPDATE' THEN
   IF ROW(new.shop_id,new.service_id,new.date_string) IS NOT DISTINCT FROM
      ROW(old.shop_id,old.service_id,old.date_string) THEN
     RETURN new;
   END IF;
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
END $guard$;

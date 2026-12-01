-- Contrato de jornadas especiales de 13 CUT. Se instala con activation.enabled=false.
-- Las fechas 24 y 31 permanecen SIN PUBLICAR hasta confirmar horarios individuales.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE TABLE public.special_booking_activation (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  shop_id uuid NOT NULL UNIQUE REFERENCES public.shops(id),
  contract_version integer NOT NULL CHECK (contract_version = 1),
  enabled boolean NOT NULL DEFAULT false
);

CREATE TABLE public.special_booking_days (
  shop_id uuid NOT NULL REFERENCES public.special_booking_activation(shop_id),
  service_date date NOT NULL,
  opens_at time NOT NULL CHECK (opens_at = time '07:00'),
  closes_at time NOT NULL,
  published_at timestamptz,
  PRIMARY KEY (shop_id, service_date),
  CHECK (
    (service_date IN (date '2026-12-23', date '2026-12-30') AND closes_at = time '23:59') OR
    (service_date IN (date '2026-12-24', date '2026-12-31') AND closes_at = time '17:00')
  )
);

CREATE TABLE public.special_booking_barbers (
  shop_id uuid NOT NULL,
  service_date date NOT NULL,
  barber_id uuid NOT NULL REFERENCES public.barbers(id),
  opens_at time NOT NULL,
  closes_at time NOT NULL,
  PRIMARY KEY (shop_id, service_date, barber_id),
  FOREIGN KEY (shop_id, service_date) REFERENCES public.special_booking_days(shop_id, service_date),
  CHECK (opens_at < closes_at AND opens_at >= time '07:00'),
  CHECK (
    closes_at <= CASE WHEN service_date IN (date '2026-12-24', date '2026-12-31')
                     THEN time '17:00' ELSE time '23:59' END
  ),
  CHECK (extract(second FROM opens_at) = 0 AND extract(second FROM closes_at) = 0)
);
CREATE INDEX special_booking_barbers_barber_idx ON public.special_booking_barbers (barber_id);

CREATE TABLE public.special_booking_services (
  shop_id uuid NOT NULL,
  service_date date NOT NULL,
  service_id uuid NOT NULL REFERENCES public.services(id),
  category text NOT NULL,
  price_override numeric(12,2),
  PRIMARY KEY (shop_id, service_date, service_id),
  FOREIGN KEY (shop_id, service_date) REFERENCES public.special_booking_days(shop_id, service_date),
  CHECK (
    (category = 'cut' AND price_override IS NOT DISTINCT FROM 500::numeric) OR
    (category = 'cut_and_beard' AND price_override IS NOT DISTINCT FROM 600::numeric) OR
    (category = 'other' AND price_override IS NULL AND
      service_date IN (date '2026-12-23', date '2026-12-30'))
  )
);
CREATE INDEX special_booking_services_service_idx ON public.special_booking_services (service_id);

CREATE TABLE public.special_booking_snapshots (
  appointment_id uuid PRIMARY KEY REFERENCES public.appointments(id),
  shop_id uuid NOT NULL,
  service_date date NOT NULL,
  service_id uuid NOT NULL REFERENCES public.services(id),
  quoted_price numeric(12,2) NOT NULL
    CHECK (quoted_price >= 0 AND quoted_price < 'Infinity'::numeric),
  request_id uuid NOT NULL,
  request_fingerprint bytea NOT NULL CHECK (octet_length(request_fingerprint) = 32),
  UNIQUE (shop_id, request_id),
  UNIQUE (appointment_id, shop_id, service_date, service_id),
  FOREIGN KEY (shop_id, service_date, service_id)
    REFERENCES public.special_booking_services(shop_id, service_date, service_id)
);
CREATE INDEX special_booking_snapshots_day_idx ON public.special_booking_snapshots (shop_id, service_date);
CREATE INDEX special_booking_snapshots_service_idx ON public.special_booking_snapshots (service_id);


ALTER TABLE public.fixed_monthly_uses
 ADD COLUMN special_appointment_id uuid UNIQUE REFERENCES public.appointments(id) ON DELETE RESTRICT;
ALTER TABLE public.special_booking_activation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_barbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.special_booking_activation,public.special_booking_days,
 public.special_booking_barbers,public.special_booking_services,public.special_booking_snapshots
 FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON TABLE public.special_booking_activation,public.special_booking_days,
 public.special_booking_barbers,public.special_booking_services TO service_role;
GRANT SELECT,INSERT ON TABLE public.special_booking_snapshots TO service_role;
-- Configuración autenticada por administración mediante RPC transaccional.
GRANT INSERT,UPDATE,DELETE ON TABLE public.special_booking_barbers TO service_role;
GRANT UPDATE ON TABLE public.special_booking_days TO service_role;

CREATE FUNCTION public.read_special_booking_offer(p_shop_id uuid, p_date date)
RETURNS TABLE (barber_id uuid, service_id uuid, opens_at time, closes_at time,
               quoted_price numeric, duration_minutes integer)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO pg_catalog, public
AS $offer$
  SELECT b.id, s.id, w.opens_at, w.closes_at,
         coalesce(r.price_override, s.price), s.duration_minutes
  FROM public.special_booking_days d
  JOIN public.special_booking_activation a USING (shop_id)
  JOIN public.special_booking_barbers w USING (shop_id, service_date)
  JOIN public.barbers b ON b.id = w.barber_id AND b.shop_id = d.shop_id AND b.active IS TRUE
  JOIN public.special_booking_services r ON r.shop_id = d.shop_id AND r.service_date = d.service_date
  JOIN public.services s ON s.id = r.service_id AND s.shop_id = d.shop_id AND s.active IS TRUE
  WHERE d.shop_id = p_shop_id AND d.service_date = p_date AND d.published_at IS NOT NULL
    AND a.contract_version = 1 AND a.enabled
    AND (coalesce(cardinality(b.service_ids), 0) = 0 OR s.id::text = ANY (b.service_ids))
    AND s.duration_minutes BETWEEN 15 AND 720
    AND (
      ceil(extract(epoch FROM w.opens_at) / 3600) * 3600 + s.duration_minutes * 60
        <= extract(epoch FROM w.closes_at)
      OR (
        -- Excepción: el 23 y 30 el último corte de 60 min es 23:00-00:00.
        -- La jornada comercial sigue cerrando 23:59. Repetir esta regla
        -- en el escritor RPC y en TODOS los triggers antes de activar.
        d.service_date IN (date '2026-12-23', date '2026-12-30')
        AND w.opens_at <= time '23:00'
        AND w.closes_at = time '23:59'
        AND s.duration_minutes = 60
        AND r.category IN ('cut', 'cut_and_beard')
      )
    )
    AND coalesce(r.price_override, s.price) >= 0
    AND coalesce(r.price_override, s.price) < 'Infinity'::numeric;
$offer$;
REVOKE ALL ON FUNCTION public.read_special_booking_offer(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_special_booking_offer(uuid, date) TO service_role;


DO $seed$ BEGIN
 IF (SELECT count(*) FROM public.barbers WHERE shop_id='11111111-1111-1111-1111-111111111113' AND active=true) <> 4 THEN
   RAISE EXCEPTION '13 CUT requiere cuatro profesionales activos verificados';
 END IF;
 IF (SELECT count(*) FROM public.services WHERE shop_id='11111111-1111-1111-1111-111111111113' AND active=true) <> 4 THEN
   RAISE EXCEPTION 'El catálogo de 13 CUT cambió; volver a auditar';
 END IF;
END $seed$;
INSERT INTO public.special_booking_activation(singleton,shop_id,contract_version,enabled)
 VALUES(true,'11111111-1111-1111-1111-111111111113',1,false);
INSERT INTO public.special_booking_days(shop_id,service_date,opens_at,closes_at,published_at)
 VALUES
 ('11111111-1111-1111-1111-111111111113','2026-12-23','07:00','23:59',now()),
 ('11111111-1111-1111-1111-111111111113','2026-12-24','07:00','17:00',NULL),
 ('11111111-1111-1111-1111-111111111113','2026-12-30','07:00','23:59',now()),
 ('11111111-1111-1111-1111-111111111113','2026-12-31','07:00','17:00',NULL);
INSERT INTO public.special_booking_barbers(shop_id,service_date,barber_id,opens_at,closes_at)
SELECT '11111111-1111-1111-1111-111111111113',d.day,b.id,'07:00'::time,'23:59'::time
FROM public.barbers b CROSS JOIN (VALUES('2026-12-23'::date),('2026-12-30'::date)) d(day)
WHERE b.shop_id='11111111-1111-1111-1111-111111111113' AND b.active=true;
INSERT INTO public.special_booking_services(shop_id,service_date,service_id,category,price_override)
SELECT '11111111-1111-1111-1111-111111111113',d.day,s.id,
 CASE s.id::text WHEN '94455fac-f8c6-41de-9dbd-41de989fe771' THEN 'cut'
 WHEN 'b160b6e7-6647-412b-bd81-53bde6d44604' THEN 'cut_and_beard' ELSE 'other' END,
 CASE s.id::text WHEN '94455fac-f8c6-41de-9dbd-41de989fe771' THEN 500
 WHEN 'b160b6e7-6647-412b-bd81-53bde6d44604' THEN 600 ELSE NULL END
FROM public.services s CROSS JOIN
 (VALUES('2026-12-23'::date),('2026-12-24'::date),('2026-12-30'::date),('2026-12-31'::date)) d(day)
WHERE s.shop_id='11111111-1111-1111-1111-111111111113' AND s.active=true AND
  (d.day NOT IN ('2026-12-24'::date,'2026-12-31'::date) OR
  s.id::text IN('94455fac-f8c6-41de-9dbd-41de989fe771','b160b6e7-6647-412b-bd81-53bde6d44604'));
COMMIT;

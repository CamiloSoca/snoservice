# 13 CUT · Jornadas especiales de diciembre de 2026

Propuesta para revisión en Factory. Se basa en la especificación incluida en la solicitud, el código local y el snapshot de columnas del 1 de diciembre de 2026. El texto completo del issue #84 y las definiciones instaladas de PostgreSQL quedan pendientes de cotejo. La apertura de estas jornadas requiere publicar el cambio de aplicación y habilitar las reglas en base de manera coordinada.

## Política por fecha en America/Montevideo

| Fecha local | Horario del local | Personal | Servicios y precios (UYU) |
| --- | --- | --- | --- |
| 2026-12-23 y 2026-12-30 | 07:00–23:59 | Confirmar los cuatro IDs activos. La jornada especial reemplaza el horario semanal de esos cuatro barberos. | Corte $500, corte y barba $600. Mechas y coloración conservan duración, especialidades y precio de catálogo. |
| 2026-12-24 y 2026-12-31 | 07:00–17:00 | Intersecar la jornada especial con el jueves individual verificado. Respetar cierres explícitos y confirmar cualquier horario faltante, inválido o heredado antes de habilitarlo. | Lista cerrada con los IDs de corte ($500) y corte y barba ($600). |

Los cuatro días omiten la expansión automática de la agenda fija. Una reserva normal existente conserva su intervalo, duración y precio guardados. Las ocurrencias históricas que ya tengan atención, uso, cortesía o cobro registrado siguen visibles como historial. Mantener los 30 días desde hoy inclusive y los comienzos en hora entera de la aplicación actual. El 31 de diciembre entra en la ventana el 2 de diciembre. Resolver la etiqueta sin año a una fecha inequívoca antes de buscar la regla. Para reservas guardadas, acotar los candidatos por local y etiqueta y resolver el año usando `created_at`, con el tratamiento actual de datos heredados. Cotejar que los índices, exclusiones y guards distingan reservas de años distintos con la misma etiqueta. Cualquier restricción incompatible requiere una propuesta revisada.

Los intervalos de reserva son semiabiertos. EXCEPCIÓN COMERCIAL ESPECÍFICA: los días 23 y 30/12, con cierre anunciado a las 23:59, aceptar también UN turno de 60 minutos iniciado exactamente a las 23:00 que finaliza a las 00:00 del día siguiente. Esa tolerancia de un minuto se aplica únicamente a este turno y a esas fechas; no autoriza un servicio de 61 minutos ni un servicio largo iniciado a las 22:00 que también llegue a medianoche, ni habilita nuevos comienzos después de las 23:00. Los días 24 y 31 mantienen cierre a las 17:00 sin tolerancias. El GET, el POST y los guards SQL deben aceptar o rechazar de forma idéntica. Evitar depender de comparaciones tipo SQL time que envuelven medianoche. Un corte que termina exactamente al empezar el siguiente turno cabe. La aplicación actual rechaza todo solapamiento y el SQL histórico contempla una tolerancia de hasta 30 minutos para algunos servicios cortos. Cotejar el issue y la base instalada antes de decidir si esa tolerancia sigue siendo parte de la regla comercial. Las pruebas de aceptación deben fijar ambos casos. Calcular el fin en minutos enteros desde medianoche o mediante fecha más intervalo para evitar que PostgreSQL envuelva `time + interval` a medianoche. Un servicio puede terminar justo al cierre.

## Preflight y backup

1. Un operador autorizado de Factory coteja el issue #84 y usa un cliente SQL conectado a Supabase con permisos de lectura de metadatos. Inventaría guards, orden de triggers, funciones auxiliares, exclusiones, índices, grants, RLS y propietarios. Coteja `validate_appointment_booking`, `guard_barbershop_booking_flex`, `guard_weekly_bookings`, `validate_fixed_booking`, `set_fixed_booking_week_skip` y, si existen, `guard_new_hourly_appointment` y `guard_new_hourly_fixed_booking`. Compara los predicados de precio, cierre, solapamiento, ocurrencia fija y duplicación de teléfono por fecha canónica. Los archivos locales 06, 13, 17, 18 y 22 en `security/production` sirven como referencia. Su presencia en el repositorio no confirma instalación. Verificar un índice único válido que permita cada FK `(shop_id, id)` en catálogo y personal. Si falta, el parche definitivo requiere una propuesta revisada para agregarlo o una garantía de pertenencia equivalente en base.
2. El administrador confirma el local, los IDs y duraciones de los servicios activos, las habilitaciones por barbero, los cuatro barberos y sus ventanas de los jueves. Antes de habilitar, revisar con el responsable los conflictos de reservas existentes por fecha real, profesional e intervalo y comprobar si hay ocurrencias ya registradas. Mantener el resultado agregado o en el entorno autorizado, sin copiar datos de clientes a Factory. Verificar el rol efectivo y `BYPASSRLS` de las rutas y los guards `SECURITY INVOKER` que leerán las tablas propuestas.
3. En el entorno autorizado, exportar y verificar un backup coherente y un respaldo de las definiciones, ACL y propietarios afectados. Registrar la huella de cada definición instalada y ensayar restauración en una base aislada. Verificar que el backup restaurado conserva triggers, restricciones, permisos y conteos de control. Preparar el parche de guards y su reversión sobre las definiciones exactas verificadas. Abortar si una huella cambia, falta un requisito o no puede verificarse el respaldo.

## SQL propuesto para revisión

El primer bloque lógico es un inventario de solo lectura. El segundo propone un modelo aditivo. Las filas de configuración y los reemplazos de guards quedan pendientes de los IDs aprobados y las definiciones obtenidas en preflight. Revisar el modelo y sus ACL como parte del cambio de base antes de autorizarlo.

```sql
-- Preflight de metadatos. Ejecutar por separado en el entorno autorizado.
SELECT c.relname, t.tgname, t.tgenabled, pg_get_triggerdef(t.oid),
       p.oid::regprocedure AS guard, md5(pg_get_functiondef(p.oid)) AS fingerprint,
       pg_get_functiondef(p.oid) AS definition
FROM pg_catalog.pg_trigger t
JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
WHERE c.oid IN ('public.appointments'::regclass, 'public.fixed_bookings'::regclass)
  AND NOT t.tgisinternal
ORDER BY c.relname, t.tgname;

SELECT p.oid::regprocedure AS routine, r.rolname AS owner, p.proacl,
       md5(pg_get_functiondef(p.oid)) AS fingerprint, pg_get_functiondef(p.oid) AS definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
WHERE n.nspname = 'public' AND p.prokind = 'f'
  AND p.proname IN ('validate_appointment_booking', 'guard_barbershop_booking_flex',
                    'guard_weekly_bookings', 'validate_fixed_booking', 'set_fixed_booking_week_skip',
                    'guard_new_hourly_appointment', 'guard_new_hourly_fixed_booking')
ORDER BY p.proname, p.oid;

SELECT conrelid::regclass AS relation, conname, pg_get_constraintdef(oid)
FROM pg_catalog.pg_constraint
WHERE conrelid IN ('public.appointments'::regclass, 'public.fixed_bookings'::regclass,
                   'public.services'::regclass, 'public.barbers'::regclass);

SELECT tablename, indexname, indexdef
FROM pg_catalog.pg_indexes
WHERE schemaname = 'public' AND tablename IN ('appointments', 'fixed_bookings', 'services', 'barbers');

-- Borrador de almacenamiento, sin configuración ni activación.
-- Requiere verificar las claves únicas (shop_id, id) antes de crear las FK.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '45s';

CREATE TABLE public.shop_calendar_exceptions (
  shop_id uuid NOT NULL REFERENCES public.shops(id),
  service_date date NOT NULL,
  open_minute smallint NOT NULL,
  close_minute smallint NOT NULL,
  suppress_fixed boolean NOT NULL DEFAULT true,
  restrict_services boolean NOT NULL,
  reservation_state text NOT NULL DEFAULT 'draft'
    CHECK (reservation_state IN ('draft', 'active', 'paused')),
  PRIMARY KEY (shop_id, service_date),
  CHECK (open_minute >= 0 AND open_minute < close_minute AND close_minute <= 1440)
);

CREATE TABLE public.shop_calendar_exception_barbers (
  shop_id uuid NOT NULL,
  service_date date NOT NULL,
  barber_id uuid NOT NULL,
  open_minute smallint NOT NULL,
  close_minute smallint NOT NULL,
  PRIMARY KEY (shop_id, service_date, barber_id),
  FOREIGN KEY (shop_id, service_date)
    REFERENCES public.shop_calendar_exceptions(shop_id, service_date),
  FOREIGN KEY (shop_id, barber_id) REFERENCES public.barbers(shop_id, id),
  CHECK (open_minute >= 0 AND open_minute < close_minute AND close_minute <= 1440)
);

CREATE TABLE public.shop_calendar_exception_services (
  shop_id uuid NOT NULL,
  service_date date NOT NULL,
  service_id uuid NOT NULL,
  price_override numeric(12,2),
  PRIMARY KEY (shop_id, service_date, service_id),
  FOREIGN KEY (shop_id, service_date)
    REFERENCES public.shop_calendar_exceptions(shop_id, service_date),
  FOREIGN KEY (shop_id, service_id) REFERENCES public.services(shop_id, id),
  CHECK (price_override >= 0 AND price_override < 'Infinity'::numeric)
);

ALTER TABLE public.shop_calendar_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_calendar_exception_barbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_calendar_exception_services ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shop_calendar_exceptions, public.shop_calendar_exception_barbers,
  public.shop_calendar_exception_services FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.shop_calendar_exceptions, public.shop_calendar_exception_barbers,
  public.shop_calendar_exception_services TO service_role;

-- Cargar y cotejar en una operación aprobada con estado inicial 'draft':
-- fechas 23/30: 420–1439 y restrict_services=false; 24/31: 420–1020 y true.
-- Cargar las ventanas verificadas y dos overrides (500/600) por fecha.
-- Validar pertenencia al local y que cada ventana de barbero esté contenida
-- en el horario del local. Verificar id, shop_id y estado activo de barbero
-- y servicio al resolver disponibilidad y al insertar la reserva.
COMMIT;
```

## Integración y activación pendientes

- `lib/calendar-booking-policy.ts` implementa cotización y grilla con la misma regla de dominio y usa fechas ISO de Montevideo. Antes de integrarlo, el servidor debe obtener la fila y sus ventanas y servicios en una lectura coherente, validar pertenencia y elegibilidad, y cotejar horarios y tarifas con la política de diciembre. Los jueves se confirman por profesional a partir de su horario individual, recortado a 07:00–17:00. Una ventana ausente deja al profesional fuera de la oferta. Un error de lectura o una discrepancia en una excepción activa debe detener la oferta hasta corregirla. Esta fase de código no conecta el módulo a la API ni a las agendas.
- Resolver una sola política por local y fecha para horarios efectivos, servicios elegibles, precio y supresión de fijos. `draft` conserva la política semanal. `active` usa la excepción y requiere una ventana del profesional confirmado. `paused` cierra las nuevas reservas de ese día en GET, POST y guard de inserción, y conserva la supresión de fijos y las transiciones de reservas existentes. Si `restrict_services` está activo, el servicio debe figurar en su lista. Sin override, usar el precio vigente del catálogo. Validar duración y especialidades contra el catálogo en cada nueva reserva.
- En `app/api/public/booking/route.ts`, exponer solo las reglas operativas, las tarifas y los intervalos ocupados incluidos en el contrato público. Selección, resumen y confirmación usan la fecha elegida. El servidor sigue determinando el local y el POST vuelve a resolver la política y persiste precio y duración como snapshots. Si la política cambió desde que se mostró la tarifa, refrescar y solicitar confirmación de la nueva tarifa antes de guardar. Mantener las lecturas privadas de agenda bajo su alcance actual.
- Aplicar la misma resolución en los guards SQL instalados. Conservar la validación de pertenencia, duración, teléfono, estado, límites y locks transaccionales. La validación de inserción debe comparar el snapshot con la tarifa efectiva y verificar intervalos de reservas normales, con los predicados semanales ajustados solo para la fecha correspondiente. Revisar también los conflictos de alta, modificación y restauración de fijos contra reservas normales en fechas suprimidas. Proteger los cambios de configuración frente a inserts concurrentes bajo el mecanismo de serialización verificado.
- En `components/AgendaCalendar.tsx`, `lib/fixed-booking-occurrence.ts` y la API de agenda, omitir ocurrencias futuras en esas fechas y conservar el historial registrado. Cotejar también la elegibilidad de completar, cobrar u omitir fijos y la planificación de avisos para que una ocurrencia suprimida no cree trabajo, consumo ni avisos pendientes. Los flujos de cancelación y finalización de reservas normales existentes deben seguir operativos. Revisar los mapeos de admin y barbero, incluido `lib/booking-store.ts`, para tomar el precio de la reserva desde `price_snapshot`. Comprobar con revisión humana que los flujos financieros actuales ya respetan ese snapshot.
- Ensayar en staging sintético con reglas en `draft` primero. Tras verificar aplicación, funciones y ACL compatibles, pasar a `active` únicamente las cuatro fechas aprobadas para 13 CUT e invalidar las vistas afectadas. Confirmar que el resto del calendario mantiene la política semanal. Ante una discrepancia, pasar las fechas afectadas a `paused` y aplicar la reversión.

## Mensualidades · siguiente etapa

`fixed_monthly_plans` vincula el plan a `fixed_bookings`. `fixed_monthly_periods` registra el mes pagado y congela precio y cantidad incluida. `fixed_monthly_uses` registra consumos vinculados al período, con unicidad por fijo y fecha de ocurrencia. El cierre de un fijo usa un lock sobre `fixed_bookings` y cruza consumos, cobros y cortesías. Según la migración local del 5 de noviembre, la comisión mensual del empleado se acredita al registrar el pago del período y el uso individual registra comisión cero. El snapshot no muestra una relación entre uso mensual y `appointments.id`.

En la siguiente etapa, verificar la identidad por un canal previamente asociado al abonado o por una cuenta verificada y vinculada al plan. La redención de un corte incluido debe referenciar una reserva normal, su período de diciembre y el mismo local. Reservar cupo junto con la creación de la cita. Ambos flujos, semanal y excepcional, deben consultar el mismo saldo de retenciones activas y consumos bajo el mismo orden de bloqueos. Liberar la retención al cancelar y convertirla en consumo al completar de forma idempotente. Usar una clave única por reserva y probar una carrera por el último cupo entre un consumo semanal y una reserva especial, además de reintentos y cancelaciones. Una cita cubierta conserva la tarifa de referencia y registra el importe exigible de cero sin un segundo ingreso ni comisión. Validar con administración cómo atender cruces de profesional, cancelaciones y no presentación. El RPC de una ocurrencia semanal exige día recurrente y no corresponde a una cita extraordinaria. Esta propuesta requiere revisión separada de identidad, caja y liquidaciones.

## Pruebas de aceptación y reversión

- Con reloj de Montevideo y datos sintéticos, reservar el 22 con la política semanal, el 23 con horario y precio especial, y cruzar diciembre a enero. Verificar 31 fuera de ventana el 1/12 y dentro el 2/12. Probar un corte que termina exactamente al empezar otro turno, solapamiento real y un servicio que rebasa 17:00. Con datos sintéticos, a las 23:00 en 23/30 un servicio de 59 minutos y uno de 60 minutos caben; uno de 61 minutos se rechaza. La oferta pública debe incluir 23:00 para 60 minutos, pero no para servicios más largos. Los demás días no reciben esta excepción. Verificar horas de los cuatro profesionales el 23/30 y un jueves cerrado o sin ventana confirmada el 24/31.
- Aceptar mechas el 23 con precio de catálogo, rechazarlas el 24 y repetir los casos espejo el 30/31. Verificar $500/$600 en selección, confirmación, detalle de barbero y administración. Probar coincidencia de GET, POST y guard SQL, incluso rechazos directos por precio, duración, local, servicio o profesional inválidos. Ejecutar además pruebas de reservas simultáneas para el mismo hueco.
- Comprobar que un fijo del miércoles no bloquea el 30, que los fijos fuera de las cuatro fechas siguen vigentes y que una reserva normal existente sigue ocupando su intervalo. Sembrar una reserva de otro año con la misma etiqueta y verificar que no bloquee un turno del año correcto. Comparar antes y después IDs, estados, duración, precios y conteos de reservas, fijos, historiales, abonos, caja y comisiones. Verificar las ACL y que la carga rechaza profesionales y servicios de otro local en staging. Ejecutar suite y compilación con las dependencias instaladas.
- Para revertir antes de recibir reservas especiales, pausar la oferta, restaurar las funciones y ACL verificadas y retirar el modelo aditivo si ya no tiene dependencias. Con reservas especiales confirmadas, pasar a `paused`, invalidar las vistas y verificar que un POST con disponibilidad anterior y un INSERT directo también rechazan la nueva reserva. Mantener historial, guards y lecturas que suprimen los fijos hasta pasar las fechas o resolver los cruces con administración. Entonces restaurar los objetos de calendario conforme al ensayo y verificar detalle, cancelación y finalización de las citas existentes. Restaurar definiciones desde el respaldo verificado sin sobreescribir las tablas de negocio ni los movimientos posteriores.

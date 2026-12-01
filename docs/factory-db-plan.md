# 13 CUT · Jornadas especiales de diciembre de 2026

Propuesta para revisión técnica y comercial. El snapshot de metadatos del 1 de diciembre de 2026 identifica tablas y columnas. La instalación efectiva de funciones, restricciones, permisos y triggers sigue pendiente de inspección. El workspace carece del plan anterior, los parches y los logs de las PR #85 y #86, y de las dependencias y documentación local de Next.js exigidas por `AGENTS.md`.

## Alcance y preflight

| Fecha local | Local | Barberos | Servicios y precios en UYU |
| --- | --- | --- | --- |
| 2026-12-23 y 2026-12-30 | 07:00 a 23:59 | Cuatro autorizados, con disponibilidad individual confirmada | Corte 500, corte y barba 600. Los demás servicios activos y habilitados para cada barbero mantienen precio y duración de catálogo. |
| 2026-12-24 y 2026-12-31 | 07:00 a 17:00 | Únicamente ventanas individuales aprobadas por fecha | Corte 500 y corte y barba 600. Lista cerrada por UUID. |

1. Conseguir el parche y las salidas de CI de ambas PR en Factory. Comparar los cambios con el contenido local. Hasta entonces, el fallo histórico de #86 queda sin identificar. La suite base local registró 242/248 aprobadas. Dos archivos requieren TypeScript. Las otras cuatro aserciones involucran estadísticas manuales (`manual-service-stats`), ficha pública del barbero (`public-home-redesign`), frecuencia de refresco (`shop-hours-save-and-live-home`) y cuadrícula de agenda (`ux-fast-agenda`). Confirmar cada contrato antes de corregir código o expectativas.
2. El operador autorizado debe confirmar el proyecto y local por slug y UUID, y validar los UUID de los dos servicios, sus duraciones, los cuatro barberos activos, sus servicios habilitados y todas las ventanas aprobadas. Una ventana ausente impide ofrecer ese barbero en la fecha. El operador debe contrastar reservas ordinarias y ocurrencias fijas ya materializadas con los horarios propuestos. Cualquier conflicto comercial requiere resolución humana previa.
3. Leer definiciones, propietario, configuración, ACL y orden efectivo de ejecución de los triggers de alta, cambios de estado y finanzas. Comparar con `security/production/13_one_way_booking_buffer_and_closing.sql`, `17_fixed_bookings_one_way.sql`, los borradores pendientes 22 y 23 de esa carpeta y la lógica mensual de `supabase/migrations/20261105_monthly_commissions_upfront.sql`. Inspeccionar también índices, claves, políticas RLS, privilegios efectivos y funciones llamadas por los triggers. Usar solo metadatos, identificadores comerciales aprobados y conteos agregados fuera de staging.
4. Registrar un punto de restauración aprobado y comprobarlo restaurando en un entorno aislado. Comparar funciones, grants, RLS, conteos e importes agregados de reservas, planes y períodos pagados, usos, avisos, cobros, cajas cerradas y comisiones. Guardar definiciones originales y ACL para reversión. Registrar la evidencia de restauración antes de autorizar la activación.

## Contrato de implementación y activación

- **Fecha y fuente de reglas.** Resolver el día ISO en `America/Montevideo` a partir de una referencia temporal común y mantener la etiqueta existente para presentación y compatibilidad. El escritor y las guardas `BEFORE INSERT` comparten el resolvedor y verifican que etiqueta y fecha coincidan. La guarda deriva el día antes de que exista el vínculo con el turno insertado. Para colisiones con registros heredados resolver año usando etiqueta, `created_at` y la ventana histórica como en `lib/agenda-calendar.ts`. Revisar casos ambiguos antes de activar. Cargar una versión común aprobada de reglas de local, barberos, servicios y agenda fija, por fecha y local. Activar las cuatro fechas juntas y publicar la revisión de agenda para invalidar cachés. `draft` conserva las reglas semanales hasta activar. `active` aplica las jornadas especiales. `paused` rechaza nuevas altas ordinarias y cubiertas en esas fechas, conserva la omisión de fijos, y mantiene consulta, cancelación y finalización de turnos existentes.
- **Disponibilidad y cotización.** Usar la misma regla en catálogo, selección, confirmación, agenda de barbero y administración. Los puntos de entrada son `components/HomeClient.tsx`, `components/BookingClient.tsx`, `app/api/public/booking/route.ts`, los bootstraps de paneles y `components/AgendaCalendar.tsx`. Mostrar el importe específico al elegir fecha y volver a cotizar desde el servidor al confirmar. Calcular precio y duración con los servicios autorizados del local y su catálogo. Mantener anticipación y grilla de la aplicación, intervalos semiabiertos y reservas ordinarias. La consulta previa orienta la interfaz. El alta vuelve a validar bajo los mismos locks que todos los escritores que compiten por el recurso, incluidas las guardas existentes. El cierre se comprueba con fechas y horas completas para impedir desbordes al día siguiente.
- **Agenda fija.** Aplicar la omisión efectiva por local y fecha en la proyección pública, `app/api/agenda/fixed/route.ts`, `AgendaCalendar`, los selectores de ocurrencias, las guardas SQL y los tres caminos de completar fijo (ordinario, mensual y cortesía). Conservar registros ya materializados, contratos, `skipped_dates`, períodos, reservas ordinarias e historial. El trigger de avisos y la rutina de claim deben descartar destinos omitidos, incluidos pendientes previamente encolados. Revisar y suspender el envío durante la conmutación para impedir que un claim anterior a la activación envíe avisos incorrectos. Preservar el historial de avisos enviados.
- **Cobertura mensual.** Resolver una identidad verificada y su vínculo autorizado al contrato en el backend. La vía pública actual no acredita identidad de abonado. Se requiere un mecanismo de identidad aprobado antes de presentar cobertura al cliente. El alta cubierta debe validar plan, servicio incluido, período pagado según fecha de servicio y pertenencia al local. Bloquear el período y contabilizar usos existentes más cupos retenidos antes de asignar el último cupo. Bajo el mismo lock, rechazar una retención si ya existe un uso u otro hold activo para el mismo contrato y día, conforme a la unicidad de usos declarada en la migración del 26 de octubre. Integrar la misma exclusión con `complete_fixed_monthly_occurrence` y cualquier escritor de usos, incluidos escritores privilegiados con acceso directo. Exigir coincidencia de local, contrato, período y fecha entre turno, hold y uso. Un retiro o cambio del vínculo de identidad debe prevenir altas nuevas y conservar el vínculo contable de reservas existentes. Definir orden común de locks para la agenda, el contrato, el período y la reserva a partir de las funciones efectivas.
- **Transiciones.** En una única transacción, alta y retención se confirman juntas, la cancelación libera un cupo pendiente una vez y la finalización convierte la retención en un uso único. Para un alta, el cliente usa una clave de solicitud aleatoria y estable durante los reintentos. El escritor deduplica por local y clave, y guarda en la misma transacción la huella canónica y el vínculo al turno. Revalida autorización antes de devolver el resultado anterior, devuelve el turno solo si coincide la huella y rechaza una reutilización incompatible. Conservar únicamente los datos indispensables para deduplicar. Las transiciones de estado deduplican por reserva y resultado y emiten avisos de confirmación una vez por alta ganadora. Una transición incompatible falla sin mutar importes. Integrar cancelación pública y cambios de estado de administrador y barbero. Confirmar cómo se aplica la unicidad existente por contrato/fecha y que un cupo cubierto no pueda chocar con usos previos. El uso por un turno ordinario cubierto debe interpretarse como consumo de abono, con trazabilidad al turno, sin convertirse en una ocurrencia fija completada de esa fecha ni en candidato a aviso como ocurrencia fija.
- **Caja y comisiones.** Preservar `price_snapshot` de lista y distinguir el monto efectivamente cobrado. En cobertura, monto cobrado cero, origen abono, sin efectivo o transferencia ficticios. Verificar `capture_completed_payment_method`, `snapshot_completed_appointment_finances`, `cash_drawer_snapshot`, `close_cash_financial`, variantes reconciliadas, agregaciones de ambos paneles y RPC de balances. Contar una sola atención para el turno cubierto. Su uso vinculado cuenta para cupo y se excluye de la suma de atenciones fijas. La comisión mensual ya se reconoce en el pago según el SQL local del 5 de noviembre. Una atención cubierta no debe generar una segunda comisión, ingreso ni cobro manual. Los turnos sin cobertura siguen usando el snapshot cobrado y la lógica contable normal. Requiere aprobación humana financiera.

## Propuesta SQL para revisión en staging

Una sección con inventario y DDL aditivo de referencia. El DDL queda envuelto en `ROLLBACK` para ensayo. No contiene filas comerciales, cambios sobre funciones en uso ni una activación. Una vez obtenido el catálogo real, el operador debe completar las funciones transaccionales y los permisos de invocación aprobados antes de habilitar lecturas y escrituras del servidor.

```sql
-- Inventario de triggers instalados, funciones asociadas y definiciones.
SELECT c.relname, t.tgname, t.tgenabled, pg_get_triggerdef(t.oid),
       p.oid::regprocedure, p.prosecdef, p.proacl, pg_get_functiondef(p.oid)
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public' AND NOT t.tgisinternal
  AND c.relname IN ('appointments', 'fixed_bookings', 'fixed_monthly_periods',
    'fixed_monthly_uses', 'fixed_monthly_notices', 'barber_monthly_commissions',
    'cash_registers', 'manual_charges')
ORDER BY c.relname, t.tgname;

SELECT c.relname, k.conname, pg_get_constraintdef(k.oid)
FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN
  ('appointments', 'fixed_bookings', 'fixed_monthly_periods', 'fixed_monthly_uses');

SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'
  AND tablename IN ('appointments', 'fixed_bookings', 'fixed_monthly_periods', 'fixed_monthly_uses');
SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname;

SELECT p.oid::regprocedure, pg_get_userbyid(p.proowner), p.proconfig, p.proacl,
       pg_get_functiondef(p.oid)
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind = 'f'
  AND p.proname ~ '(booking|appointment|monthly|cash_drawer|close_cash)';

SELECT c.relname, r.rolname, c.relrowsecurity, c.relforcerowsecurity, r.rolbypassrls,
       has_table_privilege(r.oid, c.oid, 'SELECT') AS can_select,
       has_table_privilege(r.oid, c.oid, 'INSERT') AS can_insert,
       has_table_privilege(r.oid, c.oid, 'UPDATE') AS can_update,
       has_table_privilege(r.oid, c.oid, 'DELETE') AS can_delete
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN pg_roles r
WHERE n.nspname = 'public' AND r.rolname IN ('anon', 'authenticated', 'service_role')
  AND c.relname IN ('shops', 'barbers', 'services', 'appointments', 'fixed_bookings',
    'fixed_monthly_periods', 'fixed_monthly_uses', 'fixed_monthly_notices',
    'cash_registers', 'manual_charges', 'barber_monthly_commissions');

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.special_booking_days (
  shop_id uuid NOT NULL REFERENCES public.shops(id),
  service_date date NOT NULL,
  opens_at time NOT NULL CHECK (opens_at = TIME '07:00'),
  closes_at time NOT NULL,
  restricted_services boolean NOT NULL,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'active', 'paused')),
  PRIMARY KEY (shop_id, service_date),
  CHECK (
    (service_date IN (DATE '2026-12-23', DATE '2026-12-30')
      AND closes_at = TIME '23:59' AND NOT restricted_services)
    OR (service_date IN (DATE '2026-12-24', DATE '2026-12-31')
      AND closes_at = TIME '17:00' AND restricted_services)
  )
);

CREATE TABLE public.special_booking_windows (
  shop_id uuid NOT NULL,
  service_date date NOT NULL,
  barber_id uuid NOT NULL REFERENCES public.barbers(id),
  opens_at time NOT NULL,
  closes_at time NOT NULL CHECK (closes_at > opens_at),
  PRIMARY KEY (shop_id, service_date, barber_id, opens_at),
  FOREIGN KEY (shop_id, service_date) REFERENCES public.special_booking_days
);

CREATE TABLE public.special_booking_prices (
  shop_id uuid NOT NULL,
  service_date date NOT NULL,
  service_id uuid NOT NULL REFERENCES public.services(id),
  price numeric(12,2) NOT NULL CHECK (price IN (500, 600)),
  PRIMARY KEY (shop_id, service_date, service_id),
  UNIQUE (shop_id, service_date, price),
  FOREIGN KEY (shop_id, service_date) REFERENCES public.special_booking_days
);

CREATE TABLE public.special_booking_appointments (
  appointment_id uuid PRIMARY KEY REFERENCES public.appointments(id),
  shop_id uuid NOT NULL,
  service_date date NOT NULL,
  request_key uuid NOT NULL,
  request_fingerprint bytea NOT NULL,
  UNIQUE (shop_id, request_key),
  FOREIGN KEY (shop_id, service_date) REFERENCES public.special_booking_days
);

CREATE TABLE public.special_booking_monthly_holds (
  appointment_id uuid PRIMARY KEY REFERENCES public.special_booking_appointments(appointment_id),
  period_id uuid NOT NULL REFERENCES public.fixed_monthly_periods(id),
  state text NOT NULL CHECK (state IN ('held', 'released', 'consumed')),
  monthly_use_id uuid UNIQUE REFERENCES public.fixed_monthly_uses(id),
  CHECK ((state = 'consumed') = (monthly_use_id IS NOT NULL))
);

CREATE INDEX ON public.special_booking_monthly_holds (period_id, state);

ALTER TABLE public.special_booking_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_monthly_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.special_booking_days, public.special_booking_windows,
  public.special_booking_prices, public.special_booking_appointments,
  public.special_booking_monthly_holds FROM PUBLIC, anon, authenticated, service_role;

-- Dentro de la validación de alta, después de resolver el día y la ventana:
-- (service_date + start_time) + make_interval(mins => service_duration)
--   <= service_date + least(shop_close, barber_close)
-- Limitar también la apertura a greatest(shop_open, barber_open).
-- Completar FKs compuestas por tenant tras confirmar claves existentes, o imponer
-- equivalencia con restricciones transaccionales revisadas antes de otorgar acceso.
-- La activación verifica ventanas dentro de apertura/cierre, sin cruces, barbería
-- y servicio del mismo local, cantidad aprobada de barberos y dos precios exactos.
-- La RPC de alta calcula snapshots y reserva el cupo con el período bloqueado.
-- Las RPC de transición deben reconciliar los estados de hold, turno y uso antes
-- de cualquier efecto de caja. Evitar otorgar escrituras directas sobre los holds.

ROLLBACK;
```

## Validación, publicación y reversión

1. Con un staging aislado y datos sintéticos, verificar las cuatro fechas, límites del horizonte y medianoche Montevideo, los precios por fecha del turno, servicios y barberos habilitados, duración real y cierre exacto. Con la ventana actual de 30 fechas contando hoy, el 31 entra al calendario el día 2 local. A las 23:00 probar servicios de 59 y 60 minutos. Probar huecos contiguos y superposiciones, incluidas reservas previas a media hora. Probar día normal, diciembre de otro año y otro local. Comparar cliente, paneles y API con la decisión del escritor SQL.
2. Probar agenda fija omitida en las cuatro fechas y preservada antes y después. Confirmar cero consumos, cobros y avisos por ocurrencias omitidas y conservación de reservas confirmadas y de datos históricos. Probar completar desde los tres caminos de fijo y un aviso pendiente antes de la activación. Verificar identidad de cliente, pago, plan y servicio, incluyendo intentos sin cobertura y valores de precio enviados por el cliente.
3. Usar dos sesiones coordinadas para dos altas que disputan un horario, el último cupo desde dos horarios y el último cupo entre una alta y una finalización fija normal. Probar cancelación contra finalización, reintento después del commit e interrupciones antes del commit. Verificar una única transición y conciliar estados, cupos, historial, caja abierta y cerrada y comisión del abono. Probar acceso cruzado y denegación de escrituras directas con roles reales de staging y revisar exposición de datos en errores y cachés.
4. Ejecutar build, TypeScript, lint, suite completa, integración HTTP y una verificación móvil/PWA con dependencias locales provisionadas por Factory. Continuar al release una vez aprobadas las pruebas, revisión financiera y de permisos, ensayo de restauración y reversión. Un operador autorizado debe verificar en producción la versión de esquema, commit desplegado y dominio después de la publicación. Usar lecturas, agregados y verificación de rutas sin generar reservas ni cobros de prueba irreversibles.
5. Reversión antes del primer turno especial: volver las cuatro reglas a `draft` bajo el mismo lock de activación, publicar la nueva revisión y restaurar definiciones y ACL verificadas según el ensayo de staging. Reversión con turnos existentes: pasar a `paused` bajo el mismo lock y publicar la revisión. Mantener la omisión de fijos y las rutas compatibles con los snapshots, holds y usos registrados. Conciliar antes de retirar funciones o permisos. La decisión de restaurar un respaldo debe preservar escrituras posteriores y contar con aprobación del operador. Verificar nuevamente agregados, historial, los dos paneles y disponibilidad tras revertir.

Herramienta pendiente para hacer el preflight y validar la propuesta: conexión PostgreSQL/Supabase autorizada para lectura de catálogo y un entorno staging aislado con dos sesiones. La verificación de publicación también requiere acceso autorizado de Factory a GitHub y Vercel. Este workspace permite lectura y documentación local. Los horarios y los UUID aprobados, el respaldo restaurado, las pruebas de integración y la activación de producción siguen pendientes.

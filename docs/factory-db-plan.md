# 13 CUT · Jornadas especiales de diciembre de 2026

Propuesta para revisión. El bloque prepara tablas vacías y un lector interno de tarifas y horarios. La publicación, las escrituras de reservas, la omisión de agenda fija y la operación de abonos requieren los cambios transaccionales y de aplicación descritos abajo. El runner carece de acceso autorizado a Supabase y de un PostgreSQL de ensayo. El esquema del 1 de diciembre es un inventario de columnas y RLS.

La herramienta faltante es una conexión a un clon de Supabase con permiso para leer metadatos y ensayar SQL, operada fuera de este workspace. El mismo operador debe verificar el backup restaurado y obtener las aprobaciones comercial y técnica antes de publicar. El bloque de este documento no se ejecutó.

El código local ya expone la fecha ISO en el calendario comercial, resuelve el año de las citas heredadas desde su creación y acepta ventanas confirmadas por fecha en el validador de horarios. Las lecturas de administración priorizan el precio guardado. Las rutas conservan el flujo semanal hasta la integración conjunta del lector y el escritor de jornadas. La guía de `node_modules/next/dist/docs/` de la versión fijada es un requisito del repositorio para continuar con las rutas y pantallas de Next.js.

## Preflight y dependencias

1. En un clon autorizado, obtener definiciones, orden, eventos y estado de los triggers de `appointments`, `fixed_bookings`, `fixed_monthly_periods`, `fixed_monthly_uses`, `manual_charges` y `fixed_courtesy_uses`. Exportar `pg_get_functiondef`, índices, restricciones, RLS, ACL y propietarios. Confirmar la clave única `(id, shop_id, fixed_booking_id)` de `fixed_monthly_periods`, declarada en `20261026_fixed_monthly_subscriptions.sql`. Confirmar versiones de `validate_appointment_booking`, `guard_barbershop_booking_flex`, `guard_weekly_bookings`, `validate_fixed_booking`, las tres funciones de completar fijos, los avisos y las funciones de caja. Los archivos `security/production/22_*` y `23_*` están marcados pendientes. Comparar cuerpos y orden efectivos antes de proponer sus reemplazos.
2. Un operador con lectura autorizada debe confirmar UUID y slug de 13 CUT, UUID y especialidades de los cuatro profesionales del 23 y 30, ventanas individuales aprobadas para el 24 y 31, UUID y categoría comercial de cada servicio activo, y qué servicio cubre cada plan. El snapshot no identifica estos registros. `services` carece de categoría y el slug de ejemplo no acredita el local. Registrar aprobaciones con identificadores en la operación autorizada. Mantener sin ventana a cualquier profesional pendiente del 24 y 31.
3. Revisar si ya hay reservas confirmadas, ocurrencias cobradas, avisos en cola o períodos pagados que intersecten las cuatro fechas. Resolver el año de las citas heredadas a partir de `created_at` en Montevideo y el horizonte original. Conservar los turnos confirmados y sus snapshots incluso si violarían las reglas nuevas. Validar conciliación y pagos de comisión mensual de referencia sin exportar datos personales al repositorio.
4. Obtener y restaurar un backup verificable en un entorno aislado. Guardar el punto de recuperación, inventario de funciones y triggers con sus ACL y conteos de historial. Ensayar ida y reversión con datos sintéticos, y comparar conciliación de caja, reservas e historial de abonos con la línea base. Solicitar aprobación de negocio para el tratamiento financiero y aprobación técnica para identidad, permisos y DDL. Si el ejecutor de Factory restringe DDL, RLS, `GRANT` o funciones, usar un operador de Supabase autorizado. Detener el lote ante una divergencia de catálogo o de definiciones.
5. En la operación de publicación, validar en una transacción que las cuatro fechas pertenecen al UUID aprobado de 13 CUT, que el 23 y el 30 tienen exactamente el plantel de cuatro profesionales aprobado y que el 24 y el 31 sólo tienen ventanas confirmadas. Verificar coherencia de categoría por UUID de servicio entre días y presencia de los servicios aprobados. Incluir un incremento de revisión de agenda en la transacción. El servidor debe obtener el UUID del local por su configuración confiable.

## Propuesta SQL para revisión

El bloque crea el contrato de datos con RLS cerrado al público y una consulta interna. Deja intactas las definiciones vigentes y las filas existentes. El operador debe registrar el UUID de 13 CUT confirmado en `special_booking_activation`. La fila única comienza con `enabled = false`. La publicación requiere el contrato transaccional de versión 1 y las aprobaciones del preflight. Una fecha publicada sin horarios aprobados permanece cerrada. El lector valida local, especialidad y ventana del barbero, y entrega la tarifa y la duración base. La validación de cupos e intervalos ocupados corresponde a la escritura transaccional.

```sql
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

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

CREATE TABLE public.special_monthly_period_services (
  period_id uuid NOT NULL,
  shop_id uuid NOT NULL,
  fixed_booking_id uuid NOT NULL,
  service_id uuid NOT NULL REFERENCES public.services(id),
  PRIMARY KEY (period_id, shop_id, fixed_booking_id, service_id),
  FOREIGN KEY (period_id, shop_id, fixed_booking_id)
    REFERENCES public.fixed_monthly_periods(id, shop_id, fixed_booking_id)
);
CREATE INDEX special_monthly_period_services_service_idx
  ON public.special_monthly_period_services (service_id);

CREATE TABLE public.special_monthly_claims (
  appointment_id uuid PRIMARY KEY,
  shop_id uuid NOT NULL,
  service_date date NOT NULL,
  period_id uuid NOT NULL,
  fixed_booking_id uuid NOT NULL,
  service_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('held', 'released', 'consumed')),
  FOREIGN KEY (period_id, shop_id, fixed_booking_id, service_id)
    REFERENCES public.special_monthly_period_services(period_id, shop_id, fixed_booking_id, service_id),
  FOREIGN KEY (appointment_id, shop_id, service_date, service_id)
    REFERENCES public.special_booking_snapshots(appointment_id, shop_id, service_date, service_id)
);
CREATE INDEX special_monthly_claims_period_idx ON public.special_monthly_claims (period_id);
CREATE UNIQUE INDEX special_monthly_claims_period_day_active_idx
  ON public.special_monthly_claims (period_id, service_date) WHERE state IN ('held', 'consumed');

ALTER TABLE public.special_booking_activation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_barbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_booking_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_monthly_period_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.special_monthly_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.special_booking_activation, public.special_booking_days, public.special_booking_barbers,
  public.special_booking_services, public.special_booking_snapshots,
  public.special_monthly_period_services, public.special_monthly_claims FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.special_booking_activation, public.special_booking_days, public.special_booking_barbers,
  public.special_booking_services TO service_role;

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
    AND ceil(extract(epoch FROM w.opens_at) / 3600) * 3600 + s.duration_minutes * 60
      <= extract(epoch FROM w.closes_at)
    AND coalesce(r.price_override, s.price) >= 0
    AND coalesce(r.price_override, s.price) < 'Infinity'::numeric;
$offer$;
REVOKE ALL ON FUNCTION public.read_special_booking_offer(uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_special_booking_offer(uuid, date) TO service_role;

COMMIT;
```

## Integración requerida para habilitar

### Contrato de activación y operaciones externas

- Un operador autorizado debe registrar los UUID aprobados y configurar las cuatro jornadas, los horarios por barbero, los servicios por día y los servicios incluidos por período. Validar en la misma transacción que barberos, servicios, fijos y períodos pertenecen al local de activación, y que los períodos sean de diciembre de 2026. El catálogo de metadatos provisto no basta para identificar estas filas. La tabla de períodos y servicios representa únicamente coberturas aprobadas según los términos ya pagados.
- La consulta de disponibilidad distingue tres estados. Un local ajeno sigue el calendario semanal. Una jornada de 13 CUT con contrato deshabilitado, sin publicación o con un error de consulta queda cerrada a nuevas reservas. Una jornada publicada con ninguna combinación válida también queda cerrada. Un resultado vacío de `read_special_booking_offer` por sí solo no permite distinguir esos estados.
- Proponer y revisar `create_special_booking` en el clon, con permiso exclusivo del rol de servidor. Recibe local, fecha ISO, UUID de servicio y barbero, hora, contacto validado, UUID de intento, precio y duración que el cliente vio y, cuando exista, una prueba de identidad verificable. Los últimos tres datos del navegador son condiciones de reconfirmación y acreditación, no valores autorizados para guardar. La función relee las filas bajo la misma transacción que escribe, usa el importe y la duración de la oferta, y devuelve código, fecha, hora, precio cobrable, duración, cobertura y si el intento creó o recuperó un turno. En una repetición válida conservar el código y omitir un nuevo envío de confirmación. Usar huella de solicitud calculada en servidor con una clave custodiada fuera de la base y validar pertenencia del reintento antes de devolver el código.
- Obtener los cuerpos efectivos de los triggers antes de preparar su reemplazo. Encender la reserva especial, la suspensión de fijos y el camino de cancelación y finalización como un cambio coordinado. Mantener `enabled = false` hasta completar los ensayos de permisos, concurrencia, cobro y comisión. El ejecutor automático de Factory requiere aprobación para incorporar estos cambios de funciones y ACL. Cuando un reemplazo quede fuera de sus operaciones admitidas, prepararlo y ensayarlo mediante el operador autorizado.
- Separar el cierre a nuevas reservas del tratamiento de turnos emitidos. Cerrar el lector y el alta al apagar la activación. Resolver cancelación, finalización y caja por el snapshot y el cupo persistidos, incluso tras apagarla. Para una fecha con reservas emitidas, mantener la suspensión de fijos hasta reconciliar manualmente esa jornada.
- Comprobar el contrato de escritura, transiciones y guardas en el clon antes de habilitar la fila de activación. El número de contrato indica compatibilidad y por sí solo no certifica que las funciones estén instaladas. Si la identidad del local tiene que resolverse durante una indisponibilidad de la base, usar el UUID aprobado en el despliegue. El prefijo predeterminado `13C` también puede aparecer en otro local.

### Puntos de integración

1. **Calendario y reservas.** Usar la fecha ISO que devuelve `businessDayOptions` en `lib/appointment-rules.ts` junto con la etiqueta heredada y el horizonte en Montevideo. `app/api/public/booking/route.ts` debe proyectar la oferta publicada, horarios y bloqueos sin PII en su GET. En su POST, resolver la fecha del turno en servidor y enviar a un RPC con autorización de servidor las fechas especiales. Integrar el identificador de solicitud por local y una huella del intento en la transacción. La misma solicitud reintentada debe devolver la reserva previa y una reutilización con otro contenido debe rechazarse. La respuesta y el correo usan el snapshot efectivamente persistido. Si la cotización cambió entre selección y escritura, pedir reconfirmación antes de insertar. Para un día especial pendiente de publicación o con reglas inaccesibles, cerrar la reserva de ese día. La disponibilidad convencional continúa por el flujo existente fuera de las cuatro fechas.
2. **Guardas SQL.** En el clon, preparar los reemplazos exactos de las funciones inspeccionadas. `validate_appointment_booking` debe resolver tarifa y duración por local, fecha ISO y UUID del servicio. Conservar validaciones vigentes de contacto, horizonte, duplicados y re-reserva. Como el snapshot y el cupo referencian la cita recién insertada, verificar antes de confirmar la transacción la coherencia de `quoted_price` con la oferta y de `price_snapshot` con el monto cobrable. Una guarda diferible debe rechazar escrituras directas incompletas y exigir un cupo adjudicado para un importe $0 por abono. Alinear `guard_barbershop_booking_flex`, `guard_weekly_bookings` y el guard horario, si está instalado, con la misma oferta para el día especial. Incluir el turno confirmado y cualquier completado que siga bloqueando según el contrato vigente. Comparar intervalos `[inicio, fin)` con aritmética en minutos o timestamps que conserve el día ante desbordes. Permitir fin a las 23:59, rechazar fin a medianoche y aceptar consecutivos. Mantener el lock compatible con las altas existentes y acordar un único orden de locks para agenda, reserva y abono. Leer tarifa, horario e intervalos dentro de la transacción que inserta la reserva, su snapshot y, si corresponde, su cupo. Comprobar el local, fecha y servicio de la cita y el local y mes del período al escribir los registros asociados. Las FK al historial garantizan existencia.
3. **Ocurrencias fijas.** Usar la regla de excepción del local y fecha en `lib/fixed-booking-occurrence.ts`, el GET público, `/api/agenda/fixed`, `AgendaCalendar` y `FixedAgendaManager`. Omitir la recurrencia virtual, preservando citas ordinarias, registros históricos, reglas semanales y exclusiones manuales. Adaptar `validate_fixed_booking` y la restauración de una semana para calcular conflictos sólo donde existe una ocurrencia. Validar SQL de finalización de fijos ordinarios, pagados y de cortesía, además de las inserciones directas de cobros con vínculo a una ocurrencia. En cola y claim de avisos de abono, omitir fechas suspendidas, incluidos avisos pendientes que apuntaran a ellas. Adaptar el conteo de agotamiento para considerar consumos especiales confirmados y seleccionar el siguiente fijo válido. La suspensión sola jamás genera un consumo, cobro o aviso.
4. **Abonos.** El flujo público actual recibe datos de contacto declarados y el inicio de sesión existente es de personal. Hace falta aprobación para una prueba de identidad vinculada en servidor al período pagado. Una opción es una credencial de alta entropía, con hash, propósito y vencimiento, emitida a un canal previamente verificado y consumida de forma atómica al adjudicar el cupo. Limitar intentos, impedir la enumeración y evitar credenciales y PII en URL, logs y caché. Validar vínculo, local, elegibilidad del servicio según plan aprobado, mes de servicio y cupo en el servidor. Para el mismo período, tanto la finalización semanal como la adjudicación especial deben tomar un lock exclusivo de la fila de `fixed_monthly_periods` antes del conteo. Contar usos históricos más especiales `held` o `consumed`. `released` devuelve el cupo. El máximo es el menor entre cuatro y el snapshot `included_cuts`. Rechazar una utilización duplicada en la misma fecha. Aplicar una sola transición de `held` a `consumed` o `released` junto con el cambio de estado de la cita. En repeticiones, verificar que la prueba o el derecho de reintento pertenecen al intento original antes de devolver la reserva y su código. Acordar con negocio el caso en que el profesional seleccionado difiera del que ya devengó la comisión mensual. Mientras falte identidad verificable, no conceder cobertura pública.
5. **Cobro, caja y comisión.** `appointments.price_snapshot` debe contener lo cobrable en el turno, con el precio de lista separado en el snapshot especial. Derivar la indicación de cobertura del cupo adjudicado. Actualizar las transiciones de `app/api/barber/route.ts`, `app/api/admin/route.ts` y `app/api/public/cancel/route.ts` para que participen de los mismos invariantes transaccionales. Conservar sesión y controles actuales para el personal y validar nuevamente el código y correo de cancelación pública contra la cita bloqueada. Mantener `payment_method` nulo en el turno cubierto y corregir la respuesta del barbero que actualmente proyecta `cash` por defecto. Conciliar las guardas de método de pago y el agregador `cash_drawer_snapshot` para que un turno cubierto quede fuera de cobros sin clasificar, ingresos y comisiones adicionales. El período ya cobrado se conserva y la comisión fue reconocida al pagar, según `20261105_monthly_commissions_upfront.sql`. En reservas pagas ordinarias de fiestas, caja y comisión consumen el snapshot especial cobrable. La revisión financiera confirma que no se crean cobros, egresos ni comisiones duplicados.
6. **Interfaz y sincronización.** Usar la oferta de base de datos en un aviso de inicio por el período visible, y en `BookingClient` al elegir fecha, servicio y profesional. Los pasos anteriores a la fecha pueden mostrar precio condicionado a la fecha. Antes de confirmar, mostrar monto cobrable, duración y cobertura verificada en una cotización única. Integrar horarios aprobados en el panel existente, usar el mecanismo vigente de revisión de agenda al publicar cambios y refrescar cotizaciones ante un conflicto. En los bootstraps de administrador y barbero, y en sus lecturas sin RPC, incluir situación de cobro y respetar `price_snapshot` antes que catálogo. Las lecturas de administración que pasan por `lib/booking-store.ts` ya priorizan el snapshot. Mostrar cobertura en el turno y mantenerla fuera de acciones de cobro en efectivo o transferencia. Mantener los menús existentes y comprobar móviles y PWA.

La implementación debe coordinar también `complete_fixed_monthly_occurrence`, que toma el fijo con `FOR UPDATE` y el período con `FOR SHARE` en `20261105_monthly_commissions_upfront.sql`. Cambiar la lectura compartida a un lock exclusivo antes del conteo, adoptar el mismo orden de locks para las transiciones especiales y verificar que reserva y finalización de fijo no puedan adquirirlos en orden inverso. Un uso ordinario debe considerar un cupo especial retenido como ocupado y verificar por fecha tanto los usos ordinarios como los especiales. Ante un conflicto con un uso previamente registrado, conservar el uso histórico y adjudicar únicamente a un intento que siga siendo elegible. La condición de turno cubierto sale de su adjudicación y se distingue de un turno cuyo catálogo tenga tarifa cero.

El guard versionado en `security/production/13_one_way_booking_buffer_and_closing.sql` calcula la clave de agenda con `hashtextextended(shop_id::text || ':' || barber_id::text || ':' || date_string, 0)`. Confirmar la definición instalada y adquirir la misma clave antes de leer los intervalos, usando en esa clave la etiqueta heredada aunque el contrato reciba fecha ISO. Probar una escritura concurrente desde el flujo anterior y desde el RPC. Para comparar el intervalo, resolver primero el año de las filas heredadas. Revisar manualmente las filas cuya fecha no se pueda resolver.

En `cash_drawer_snapshot`, excluir de los subtotales y de `unclassified` sólo las citas completadas con una adjudicación `consumed` del mismo local. Aplicar el filtro junto con las guardas de finalización y de registro de caja. Conservar la clasificación pendiente de los turnos históricos sin método confirmado. Comparar ambos libros de comisiones cuando un abonado elija a un profesional distinto del que ya devengó la comisión mensual.

## Pruebas de aceptación antes de publicar

- Leer `pg_trigger`, `pg_proc`, `pg_constraint`, `pg_index` y `pg_policies` del clon para comparar definiciones y permisos con el inventario del preflight. Ensayar el bloque en una restauración vacía de datos personales y confirmar que no altera filas existentes. Probar que el lector devuelve cero filas con la activación apagada o para otro local, y que una tarifa no finita o una duración que no cabe desde el primer inicio habilitado se excluyen de la oferta.
- En un clon con fixtures sintéticos, seguir reserva pública desde catálogo, fecha y horario hasta confirmación, email de prueba, cita persistida, agenda de barbero, administrador y cierre. Verificar 23 y 30 de 07:00 a 23:59 con cuatro profesionales, 24 y 31 de 07:00 a 17:00 con el subconjunto confirmado, y cierre cuando un profesional carece de ventana. Probar otras fechas, otro local y 23–31 de diciembre de otro año.
- Verificar $500, $600, duración del catálogo y tarifa habitual para otros servicios permitidos, junto con rechazo de dichos servicios los jueves. A las 23:00 comparar 59 y 60 minutos. Cubrir rangos consecutivos, cruces y huecos antes de citas existentes, citas heredadas, horarios pasados, horizonte actual y transición a enero. Comparar la disponibilidad ofertada con el resultado del RPC.
- Probar dos sesiones sobre el mismo intervalo y dos sesiones sobre el último cupo en fechas diferentes. Sólo una debe ganar en cada caso. Probar credencial de identidad inválida o vencida, período enero vs. diciembre, plan sin dicho servicio, cupo agotado, reintentos, cancelación y finalización repetida. Probar concurrencia con un consumo fijo semanal y ausencia de deadlock. Comparar antes/después filas históricas, saldos, comisiones, cobros y conciliación de caja. Rastrear que un turno cubierto no entre en conciliación como cobro pendiente de clasificar.
- Recorrer una reserva con identidad verificada, diciembre pagado y servicio cubierto. Comprobar tarifa de lista y $0 cobrable en la cotización, confirmación, email y paneles. Repetir con el período ausente y comprobar que el flujo solicita confirmar la tarifa completa antes de seguir. Modificar el catálogo en el clon después de confirmar y verificar que la cita y su cierre conservan el precio anterior. Simular oferta pendiente o inaccesible y verificar que se bloquea la escritura especial.
- Confirmar que se preservan fijos y cobros históricos, que un fijo suspendido no bloquea, que la fecha habitual siguiente vuelve a bloquear y que ningún aviso ofrece una fecha omitida. Probar permisos de `anon`, `authenticated` y servidor, tenant incorrecto y que GET público no exponga PII, planes ni cupos. Ejecutar test de navegador móvil/PWA, TypeScript y build con las dependencias fijadas en el repositorio.

## Reversión

Antes de publicar y con las tablas vacías, revocar el acceso de la aplicación y retirar la función y las tablas nuevas en orden inverso de dependencias tras un ensayo de restauración. Luego de publicar, cerrar nuevas adjudicaciones y despublicar la oferta mediante el canal administrativo autorizado. Mantener las guardas, el camino de cancelación y finalización y la interpretación contable para reservas ya emitidas: revertir completamente funciones y tablas en ese momento invalidaría snapshots o cupos vigentes. Comparar conciliación, saldos, avisos y reservas con el backup y la actividad posterior. Retirar componentes sólo tras resolver todas las reservas activas, conservar el historial y validar el cierre financiero. Restaurar un backup de producción únicamente como decisión operativa autorizada, con reconciliación explícita de escrituras posteriores al punto de recuperación.

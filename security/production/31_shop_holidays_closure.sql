-- Aplicado a Supabase producción (snoservice-db) el 2026-12-02.
-- Migración registrada: 20261202161659_shop_holidays_closure_2026_2027
-- Feriados son cierres por fecha del local, no modificaciones al horario semanal.
create table if not exists public.shop_holidays (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  holiday_date date not null,
  name text not null check (length(btrim(name)) between 2 and 120),
  is_closed boolean not null default true,
  created_at timestamptz not null default now(),
  unique (shop_id, holiday_date)
);
alter table public.shop_holidays enable row level security;
revoke all on public.shop_holidays from public, anon, authenticated;
grant select on public.shop_holidays to anon, authenticated;
drop policy if exists shop_holidays_public_read on public.shop_holidays;
create policy shop_holidays_public_read on public.shop_holidays
  for select to anon, authenticated using (is_closed = true);

insert into public.shop_holidays (shop_id, holiday_date, name, is_closed) values
 ('11111111-1111-1111-1111-111111111113', '2026-12-25', 'Navidad', true),
 ('11111111-1111-1111-1111-111111111113', '2027-01-01', 'Año Nuevo', true)
on conflict (shop_id,holiday_date) do update
set name=excluded.name, is_closed=excluded.is_closed;

-- Guardia transaccional para cualquier origen que intente crear o mover turnos.
-- Permitir cancelar y completar reservas previas sin cambiar sus horarios.
create or replace function public.guard_shop_holiday_appointment()
returns trigger language plpgsql set search_path to 'pg_catalog','public'
as $guard$
declare v_day date;
begin
 if new.status='cancelado' then return new; end if;
 if tg_op='UPDATE'
   and old.status is distinct from 'cancelado'
   and new.status is distinct from 'cancelado'
   and row(new.shop_id,new.date_string,new.time_slot,new.barber_id) is not distinct from
       row(old.shop_id,old.date_string,old.time_slot,old.barber_id)
 then return new; end if;
 v_day:=public.booking_date_from_label(new.date_string);
 if v_day is not null and exists(
   select 1 from public.shop_holidays
   where shop_id=new.shop_id and holiday_date=v_day and is_closed=true
 ) then
   raise exception 'La barbería está cerrada por feriado en esta fecha'
      using errcode='23514';
 end if;
 return new;
end $guard$;
drop trigger if exists trg_guard_shop_holiday_appointment on public.appointments;
create trigger trg_guard_shop_holiday_appointment
 before insert or update of shop_id,date_string,time_slot,barber_id,status
 on public.appointments for each row execute function public.guard_shop_holiday_appointment();

-- Los turnos fijos semanales se conservan; se impide materializar, pagar o
-- completar una ocurrencia de un viernes cerrado.
create or replace function public.guard_shop_holiday_fixed_occurrence()
returns trigger language plpgsql set search_path to 'pg_catalog','public'
as $guard$
declare v_day date; v_fixed uuid;
begin
 if tg_table_name='manual_charges' then
   v_day:=new.fixed_occurrence_date; v_fixed:=new.fixed_booking_id;
 elsif tg_table_name='fixed_monthly_uses' then
   v_day:=new.occurrence_date; v_fixed:=new.fixed_booking_id;
 elsif tg_table_name='fixed_courtesy_uses' then
   v_day:=new.occurrence_date; v_fixed:=new.fixed_booking_id;
 else return new; end if;
 if v_fixed is not null and v_day is not null and exists(
   select 1 from public.shop_holidays
   where shop_id=new.shop_id and holiday_date=v_day and is_closed=true
 ) then
   raise exception 'No se puede completar un cliente fijo: barbería cerrada por feriado'
     using errcode='23514';
 end if;
 return new;
end $guard$;
drop trigger if exists trg_guard_shop_holiday_fixed_manual on public.manual_charges;
create trigger trg_guard_shop_holiday_fixed_manual
 before insert or update on public.manual_charges for each row
 execute function public.guard_shop_holiday_fixed_occurrence();
drop trigger if exists trg_guard_shop_holiday_fixed_monthly on public.fixed_monthly_uses;
create trigger trg_guard_shop_holiday_fixed_monthly
 before insert or update on public.fixed_monthly_uses for each row
 execute function public.guard_shop_holiday_fixed_occurrence();
drop trigger if exists trg_guard_shop_holiday_fixed_courtesy on public.fixed_courtesy_uses;
create trigger trg_guard_shop_holiday_fixed_courtesy
 before insert or update on public.fixed_courtesy_uses for each row
 execute function public.guard_shop_holiday_fixed_occurrence();
revoke execute on function public.guard_shop_holiday_appointment() from public,anon,authenticated;
revoke execute on function public.guard_shop_holiday_fixed_occurrence() from public,anon,authenticated;

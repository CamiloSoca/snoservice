-- Caché durable de publicaciones públicas de Instagram para 13 CUT.
-- Aplicada a snoservice-db (producción) el 2026-12-02.
-- No contiene OAuth, datos de clientes ni información privada.
create table if not exists public.instagram_feed_cache (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  posts jsonb not null default '[]'::jsonb
    check (jsonb_typeof(posts) = 'array' and jsonb_array_length(posts) <= 12),
  fetched_at timestamptz,
  checked_at timestamptz not null default '1970-01-01T00:00:00Z'::timestamptz
);

alter table public.instagram_feed_cache enable row level security;
revoke all on public.instagram_feed_cache from public, anon, authenticated;
grant select, insert, update, delete on public.instagram_feed_cache to service_role;

insert into public.instagram_feed_cache (shop_id)
values ('11111111-1111-1111-1111-111111111113'::uuid)
on conflict (shop_id) do nothing;

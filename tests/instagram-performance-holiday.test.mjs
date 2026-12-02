import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('caché durable de Instagram sólo guarda publicaciones públicas y bloquea anon',()=>{
  const sql=read('security/production/32_instagram_feed_cache.sql');
  assert.match(sql,/instagram_feed_cache/);
  assert.match(sql,/posts jsonb not null/);
  assert.match(sql,/enable row level security/);
  assert.match(sql,/revoke all on public\.instagram_feed_cache from public, anon, authenticated/);
  assert.match(sql,/to service_role/);
  assert.doesNotMatch(sql,/access_token|client_phone|client_email|SESSION_SECRET/);
});

test('el endpoint sirve una copia persistida y refresca sin bloquear al cliente',()=>{
  const server=read('lib/instagram-server.ts');
  const api=read('app/api/public/instagram/route.ts');
  assert.match(server,/\.from\('instagram_feed_cache'\)/);
  assert.match(server,/\.lt\('checked_at',new Date/);
  assert.match(server,/if\(!posts\.length\)return previous\?\.posts\|\|\[\]/);
  assert.match(server,/refreshInBackground/);
  assert.match(api,/await connection\(\)/);
  assert.match(api,/after\(async\(\)=>\{await refreshInstagramFeedCache\(\);\}\)/);
  assert.match(api,/stale-while-revalidate/);
  assert.doesNotMatch(api,/access_token|client_email|client_phone/);
});

test('galería recupera fotos recientes y da prioridad a primera imagen real',()=>{
  const component=read('components/InstagramCarousel.tsx');
  assert.match(component,/previouslyLoadedPosts/);
  assert.match(component,/PUBLIC_CACHE_AGE_MS/);
  assert.match(component,/safePublicPosts\(data\?\.posts\)/);
  assert.match(component,/loading=\{index === cloneCount \? 'eager' : 'lazy'\}/);
  assert.match(component,/fetchPriority=\{index === cloneCount \? 'high' : 'auto'\}/);
  assert.doesNotMatch(component,/new IntersectionObserver/);
});

test('detalles navideños están aislados, no son interactivos y respetan movimiento reducido',()=>{
  const home=read('components/HomeClient.tsx');
  const gallery=read('components/InstagramCarousel.tsx');
  const decorations=read('components/HolidayDetails.tsx');
  const css=read('app/globals.css');
  assert.match(home,/<HolidayOrnaments \/>/);
  assert.doesNotMatch(home, /HolidayCandyCane/);
  assert.doesNotMatch(decorations, /HolidayCandyCane|<svg|useId/);
  assert.match(home, /holiday-campaign-hero/);
  assert.match(home, /holiday-campaign-team/);
  assert.match(css, /\.holiday-campaign-team::before/);
  assert.match(css, /\.holiday-campaign-hero::after/);
  assert.doesNotMatch(css, /\.holiday-candy/);
  assert.match(gallery,/<HolidayGalleryTrim \/>/);
  assert.match(decorations,/America\/Montevideo/);
  assert.match(css,/pointer-events: none/); // decoración nunca recibe toques
  assert.match(css,/@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css,/\.holiday-ornaments/);
});

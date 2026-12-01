import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const page=read('app/page.tsx');
const home=read('components/HomeClient.tsx');
const bookPage=read('app/agendar/page.tsx');
const bookClient=read('components/BookingClient.tsx');
const provider=read('components/PublicShopProvider.tsx');
const admin=read('app/admin/page.tsx');
const bookApi=read('app/api/public/booking/route.ts');

test('Inicio entrega banner sin esperar a la consulta de productos',()=>{
 assert.match(page,/const featuredRetail=getPublicRetailProducts\(\)\.catch/);
 assert.match(page,/const shop=await getServerPublicShopData\(\)/);
 assert.doesNotMatch(page,/await Promise\.all\(\[\s*getServerPublicShopData\(\),\s*getPublicRetailProducts/);
 assert.match(home,/function FeaturedRetailSection/);
 assert.match(home,/use\(products\)/);
 assert.match(home,/<Suspense fallback=/);
 assert.match(home,/Reservar turno/);
});

test('Reservar entrega servicios y barberos en HTML desde cache servidor',()=>{
 assert.match(bookPage,/getServerPublicShopData/);
 assert.match(bookPage,/await connection\(\)/);
 assert.match(bookPage,/<BookingClient initialShop=\{initialShop\}/);
 assert.doesNotMatch(bookPage,/PublicShopGate/);
 assert.match(bookClient,/seedPublicShopData\(initialShop\)/);
 assert.match(bookClient,/fetchPublicBookingAvailability\(\)/);
 assert.match(bookApi,/\.neq\('status', 'cancelado'\)/);
});

test('Layout no duplica el catálogo de Inicio y Reservar',()=>{
 assert.match(provider,/if \(!pathname\.startsWith\('\/barbero'\)\) return;/);
 assert.match(provider,/refreshIfNeeded/);
 assert.match(provider,/activePanel\?window\.setInterval/);
});

test('Admin evita una segunda carga financiera al abrir pero reconcilia al cambiar pestaña',()=>{
 assert.match(admin,/const previousFinancialTab=useRef<string\|null>\(null\)/);
 assert.match(admin,/const previousTab=previousFinancialTab\.current/);
 assert.match(admin,/if \(previousTab!==null && previousTab!==activeTab\) void reconcile\(\)/);
 assert.match(admin,/window\.setInterval\(\(\) => \{void reconcile\(\);\}, 60_000\)/);
});

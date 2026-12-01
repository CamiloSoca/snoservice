import {Suspense} from 'react';
import {connection} from 'next/server';
import HomeClient from '@/components/HomeClient';
import {InitialShopSkeleton,InitialShopError} from '@/components/InitialShopState';
import {getServerPublicShopData} from '@/lib/server-public-shop';
import {getPublicRetailProducts} from '@/lib/server-public-retail';

// Mostrar el catálogo público desde el servidor, sin esperar a que
// el móvil descargue JavaScript y después consulte /api/public/shop.
async function HomeContent(){
  // Evita prerender en build sin credenciales; se resuelve con caché al servir.
  await connection();
  try {
    // Iniciar productos en paralelo, sin impedir que el banner de Inicio
    // se muestre si el catálogo tarda o debe revalidar su caché.
    const featuredRetail=getPublicRetailProducts().catch(()=>[]);
    const shop=await getServerPublicShopData();
    return <HomeClient initialShop={shop} featuredRetail={featuredRetail}/>;
  } catch {
    return <InitialShopError label="No se pudo cargar la información del local. Intentá de nuevo."/>;
  }
}

export default function HomePage(){
  return <Suspense fallback={<InitialShopSkeleton variant="home" label="Preparando tu experiencia..."/>}>
    <HomeContent/>
  </Suspense>;
}

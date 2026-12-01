import {Suspense} from 'react';
import {connection} from 'next/server';
import BookingClient from '@/components/BookingClient';
import {InitialShopSkeleton,InitialShopError} from '@/components/InitialShopState';
import {getServerPublicShopData} from '@/lib/server-public-shop';

// Los servicios y barberos llegan con el HTML. La agenda de horarios
// ocupados se valida aparte en la API y nunca se guarda en caché pública.
async function BookingContent(){
  await connection();
  try {
    const initialShop=await getServerPublicShopData();
    return <BookingClient initialShop={initialShop}/>;
  } catch {
    return <InitialShopError label="No se pudo cargar la agenda. Intentá de nuevo."/>;
  }
}

export default function AgendarPage(){
  return <Suspense fallback={<InitialShopSkeleton variant="booking" label="Preparando servicios y barberos..."/>}>
    <BookingContent/>
  </Suspense>;
}

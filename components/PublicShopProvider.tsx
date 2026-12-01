'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { InitialShopError, InitialShopSkeleton } from '@/components/InitialShopState';
import type { PublicShopData } from '@/lib/public-shop-data';
import {
  getPublicShopData,
  getPublicShopSnapshot,
  getServerPublicShopSnapshot,
  publicShopNeedsRefresh,
  subscribePublicShop,
} from '@/lib/public-shop-data';

type LoadingVariant = 'home' | 'booking' | 'barber';

// Kept inside app/layout.tsx. Unlike a page component, this effect and the
// shared store survive client-side navigation. Only public data is persisted.
export function PublicShopProvider({children}: {children: React.ReactNode}) {
  const pathname = usePathname();
  useEffect(() => {
    // Inicio y Reservar ya reciben el catálogo con SSR y lo comparten
    // al hidratar. No iniciar otra petición desde el layout al montar.
    // El portal de barbero conserva su carga pública para elegir perfil.
    if (!pathname.startsWith('/barbero')) return;
    let stopped = false;
    const refreshIfNeeded = () => {
      if (stopped || document.visibilityState === 'hidden' || !publicShopNeedsRefresh()) return;
      void getPublicShopData().catch(() => {});
    };

    refreshIfNeeded();
    // Solo el selector de barberos usa el catálogo público en cliente.
    const activePanel=pathname.startsWith('/barbero');
    const interval=activePanel?window.setInterval(refreshIfNeeded, 30_000):null;
    window.addEventListener('focus', refreshIfNeeded);
    document.addEventListener('visibilitychange', refreshIfNeeded);
    return () => {
      stopped = true;
      if(interval!==null)window.clearInterval(interval);
      window.removeEventListener('focus', refreshIfNeeded);
      document.removeEventListener('visibilitychange', refreshIfNeeded);
    };
  }, [pathname]);

  return <>{children}</>;
}

// A subsequent route uses the previous public snapshot immediately, not a
// full-page loading screen followed by another network request.
export function PublicShopGate({
  variant,
  label,
  children,
}: {
  variant: LoadingVariant;
  label: string;
  children: (shop: PublicShopData) => React.ReactNode;
}) {
  const snapshot = useSyncExternalStore(
    subscribePublicShop,
    getPublicShopSnapshot,
    getServerPublicShopSnapshot,
  );

  if (snapshot.data) return <>{children(snapshot.data)}</>;
  if (snapshot.state === 'error') {
    return <InitialShopError label="No se pudo cargar la información del local. Comprobá tu conexión e intentá de nuevo." />;
  }
  return <InitialShopSkeleton variant={variant} label={label} />;
}

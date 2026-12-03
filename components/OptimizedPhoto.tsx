'use client';

import Image, {type ImageProps} from 'next/image';
import {useState} from 'react';

type Props = Omit<ImageProps, 'src' | 'unoptimized'> & {src: string};

// Mantener alineado con remotePatterns. URLs antiguas/desconocidas siguen
// mostrando el original en lugar de producir un error del optimizador.
function canOptimize(src:string):boolean {
  if(src.startsWith('/') && !src.startsWith('//'))return true;
  try {
    const u=new URL(src);
    if(u.protocol!=='https:'||u.username||u.password||u.port)return false;
    return (u.hostname.endsWith('.supabase.co') && u.pathname.startsWith('/storage/v1/object/public/')) ||
      (u.hostname==='www.bookly.uy' && u.pathname.startsWith('/uploads/')) ||
      (/^[a-z0-9-]+\.cdninstagram\.com$/i.test(u.hostname) && u.pathname.startsWith('/v/'));
  } catch {return false;}
}

export default function OptimizedPhoto({src,onError,...props}:Props) {
  const [fallbackSrc,setFallbackSrc]=useState<string|null>(null);
  const optimize=canOptimize(src)&&fallbackSrc!==src;
  return <Image {...props} src={src} unoptimized={!optimize}
    onError={event=>{
      // Una sola recuperación directa si el upstream firmado/encoder falla.
      if(optimize)setFallbackSrc(src);
      else onError?.(event);
    }}/>;
}

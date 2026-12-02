import {NextResponse, after} from 'next/server';
import {getPublicInstagramSnapshot,refreshInstagramFeedCache} from '@/lib/instagram-server';

// Primero servir fotos guardadas; nunca obligar al cliente a esperar Meta.
// La revalidación se ejecuta después de despachar la respuesta.
export async function GET() {
  try {
    const {posts,refreshInBackground}=await getPublicInstagramSnapshot();
    if(refreshInBackground) {
      after(async()=>{await refreshInstagramFeedCache();});
    }
    return NextResponse.json({posts},{
      headers:{'Cache-Control':'public, max-age=0, s-maxage=60, stale-while-revalidate=300'},
    });
  }catch {
    return NextResponse.json({posts:[]},{
      headers:{'Cache-Control':'no-store'},
    });
  }
}

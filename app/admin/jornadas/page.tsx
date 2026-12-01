import Link from 'next/link';
import {redirect} from 'next/navigation';
import {requireAdminSession} from '@/lib/session';
import DecemberAdminSchedule from '@/components/DecemberAdminSchedule';
export default async function JornadasEspecialesPage(){
 const session=await requireAdminSession();
 if(!session)redirect('/admin');
 return <main className="min-h-dvh bg-zinc-950 px-4 pb-12 pt-[calc(env(safe-area-inset-top)+1.5rem)] text-white">
   <div className="mx-auto max-w-2xl space-y-5">
    <Link href="/admin" className="inline-flex min-h-11 items-center text-sm font-semibold text-zinc-300 hover:text-white">
      ← Volver a administración
    </Link>
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#ccab80]">13 CUT · administración</p>
      <h1 className="mt-2 text-2xl font-extrabold tracking-tight">Jornadas de diciembre</h1>
    </div>
    <DecemberAdminSchedule/>
   </div>
 </main>;
}

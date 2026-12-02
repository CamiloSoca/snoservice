import 'server-only';

import crypto from 'node:crypto';
import { getSupabaseServer, SHOP_UUID } from '@/lib/supabase-server';

export type InstagramPost = {
  id: string;
  imageUrl: string;
  permalink: string;
  caption: string;
  likeCount: number | null;
  isVideo: boolean;
};

type InstagramConnection = {
  shop_id: string;
  username: string;
  instagram_user_id: string;
  access_token_encrypted: string;
  token_expires_at: string;
  updated_at: string;
};

type InstagramMedia = {
  id?: string;
  media_type?: string;
  media_url?: string;
  thumbnail_url?: string;
  permalink?: string;
  caption?: string;
  timestamp?: string;
  like_count?: number | null;
};

const IG_HOST = 'https://graph.instagram.com';
const CACHE_MS = 5 * 60 * 1000;
const EMPTY_CACHE_MS = 60 * 1000;
const REFRESH_BEFORE_MS = 20 * 24 * 60 * 60 * 1000;
let feedCache: { shop: string; expires: number; posts: InstagramPost[] } | null = null;
let pendingFeed: Promise<InstagramPost[]> | null = null;

export function instagramOAuthConfig(): { appId: string; appSecret: string; redirectUri: string } | null {
  const appId = process.env.INSTAGRAM_APP_ID?.trim() || '';
  const appSecret = process.env.INSTAGRAM_APP_SECRET?.trim() || '';
  const redirectUri = process.env.INSTAGRAM_REDIRECT_URI?.trim() || '';
  if (!appId || !appSecret || !redirectUri) return null;
  try {
    const uri = new URL(redirectUri);
    if ((uri.protocol !== 'https:' && process.env.NODE_ENV === 'production') ||
      uri.pathname !== '/api/admin/instagram/callback' || uri.search || uri.hash) return null;
  } catch { return null; }
  return { appId, appSecret, redirectUri };
}

function cipherKey(): Buffer {
  const secret = process.env.SESSION_SECRET || '';
  if (secret.length < 32) throw new Error('No se configuró SESSION_SECRET.');
  return crypto.createHmac('sha256', secret).update('snoservice-instagram-token-encryption-v1').digest();
}

export function encryptInstagramToken(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', cipherKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url')].join('.');
}

function decryptInstagramToken(value: string): string {
  const [version, iv, tag, contents] = value.split('.');
  if (version !== 'v1' || !iv || !tag || !contents) throw new Error('Token de Instagram inválido.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', cipherKey(),
    Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(contents, 'base64url')),
    decipher.final()]).toString('utf8');
}

async function getConnection(): Promise<InstagramConnection | null> {
  if (!SHOP_UUID) return null;
  const { data, error } = await getSupabaseServer().from('instagram_connections')
    .select('shop_id,username,instagram_user_id,access_token_encrypted,token_expires_at,updated_at')
    .eq('shop_id', SHOP_UUID).maybeSingle();
  if (error) throw new Error('No se pudo consultar la conexión de Instagram.');
  return data as InstagramConnection | null;
}

// Se usa solo en el panel ADMIN. «Guardada» no implica autorización válida.
// Las respuestas contienen estados técnicos, jamás credenciales ni datos de publicaciones.
export async function getInstagramConnectionStatus() {
  const connection = await getConnection();
  let feedStatus: 'ok' | 'empty' | 'error' | 'not_connected' =
    connection ? 'error' : 'not_connected';
  let failureCode: string | null = null;
  if (connection) {
    try {
      const posts = await fetchInstagramFeed();
      feedStatus = posts.length ? 'ok' : 'empty';
    } catch (error) {
      failureCode = safeInstagramErrorCode(error);
      console.warn('INSTAGRAM_ADMIN_FEED_ERROR', failureCode);
    }
  }
  return {
    configured: Boolean(instagramOAuthConfig()),
    connected: Boolean(connection),
    username: connection?.username || null,
    savedAt: connection?.updated_at || null,
    feedStatus, failureCode,
  };
}

function safeInstagramErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return 'IG_UNKNOWN';
  if (/^IG_META_HTTP_[1-5][0-9]{2}(?:_CODE_[0-9]+)?(?:_SUB_[0-9]+)?$/.test(error.message))
    return error.message;
  if (error.message === 'IG_TOKEN_DECRYPT_FAILED') return 'IG_TOKEN_DECRYPT_FAILED';
  if (error.message.includes('venció')) return 'IG_TOKEN_EXPIRED';
  if (error.message.includes('No se pudo consultar la conexión')) return 'IG_CONNECTION_DB_ERROR';
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return 'IG_META_TIMEOUT';
  return 'IG_UNKNOWN';
}

export async function saveInstagramConnection(input: {
  username: string; userId: string; accessToken: string; expiresIn: number;
}): Promise<void> {
  if (!SHOP_UUID) throw new Error('La barbería no está configurada.');
  const { error } = await getSupabaseServer().from('instagram_connections').upsert({
    shop_id: SHOP_UUID,
    username: input.username,
    instagram_user_id: input.userId,
    access_token_encrypted: encryptInstagramToken(input.accessToken),
    token_expires_at: new Date(Date.now() + input.expiresIn * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'shop_id' });
  if (error) throw new Error('No se pudo guardar la conexión de Instagram.');
  feedCache = null;
}

async function metaGet(path: string, token: string, params: Record<string, string>) {
  const uri = new URL(IG_HOST + path);
  for (const [key, value] of Object.entries(params)) uri.searchParams.set(key, value);
  const response = await fetch(uri, {
    headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    // Nunca registrar el body completo ni el access_token.
    // Solo HTTP y códigos numéricos aprobados por Meta, seguros para logs.
    const result = await response.json().catch(() => null) as {
      error?: { code?: unknown; error_subcode?: unknown }
    } | null;
    const code = result?.error?.code;
    const subcode = result?.error?.error_subcode;
    const suffix = (typeof code === 'number' && Number.isInteger(code) ? '_CODE_' + code : '') +
      (typeof subcode === 'number' && Number.isInteger(subcode) ? '_SUB_' + subcode : '');
    throw new Error('IG_META_HTTP_' + response.status + suffix);
  }
  return response.json() as Promise<unknown>;
}

export async function exchangeInstagramAuthorizationCode(code: string): Promise<{
  username: string; userId: string; accessToken: string; expiresIn: number;
}> {
  const config = instagramOAuthConfig();
  if (!config) throw new Error('Falta la configuración de Meta.');
  const shortResponse = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.appId, client_secret: config.appSecret,
      grant_type: 'authorization_code', redirect_uri: config.redirectUri, code,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  if (!shortResponse.ok) throw new Error('Instagram rechazó la autorización.');
  const short = await shortResponse.json() as { access_token?: string; user_id?: number | string };
  if (!short.access_token || !short.user_id) throw new Error('La respuesta de Instagram es inválida.');

  const long = await metaGet('/access_token', short.access_token, {
    grant_type: 'ig_exchange_token',
    client_secret: config.appSecret,
    access_token: short.access_token,
  }) as { access_token?: string; expires_in?: number };
  if (!long.access_token || !Number.isFinite(long.expires_in) ||
    (long.expires_in || 0) < 3600) throw new Error('No se pudo obtener el acceso prolongado.');

  const profile = await metaGet('/me', long.access_token, { fields: 'id,username' }) as {
    id?: string; username?: string;
  };
  const username = profile.username?.toLowerCase() || '';
  const expected = (process.env.INSTAGRAM_EXPECTED_USERNAME || '13.cut')
    .replace(/^@/, '').toLowerCase();
  if (username !== expected) throw new Error('La cuenta autorizada no es @' + expected + '.');

  return {
    username, userId: String(profile.id || short.user_id),
    accessToken: long.access_token, expiresIn: long.expires_in!,
  };
}

async function tokenForConnection(connection: InstagramConnection): Promise<string> {
  let token: string;
  try {
    token = decryptInstagramToken(connection.access_token_encrypted);
  } catch {
    throw new Error('IG_TOKEN_DECRYPT_FAILED');
  }
  const expiry = Date.parse(connection.token_expires_at);
  if (!Number.isFinite(expiry) || expiry <= Date.now()) {
    throw new Error('El acceso a Instagram venció; volvé a conectarlo.');
  }
  if (expiry > Date.now() + REFRESH_BEFORE_MS) return token;

  // El token se renueva sin intervención del dueño mientras siga vigente.
  const refreshed = await metaGet('/refresh_access_token', token, {
    grant_type: 'ig_refresh_token', access_token: token,
  }) as { access_token?: string; expires_in?: number };
  if (!refreshed.access_token || !Number.isFinite(refreshed.expires_in) ||
    (refreshed.expires_in || 0) < 3600) throw new Error('Instagram no renovó el acceso.');
  await saveInstagramConnection({
    username: connection.username, userId: connection.instagram_user_id,
    accessToken: refreshed.access_token, expiresIn: refreshed.expires_in!,
  });
  return refreshed.access_token;
}

function isPublicHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('https://')) return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

async function fetchInstagramFeed(): Promise<InstagramPost[]> {
  const connection = await getConnection();
  if (!connection) return [];
  const accessToken = await tokenForConnection(connection);
  // Likes son opcionales: si Meta rechaza este campo, conservar la galería.
  const baseFields = 'id,media_type,media_url,thumbnail_url,permalink,caption,timestamp';
  let response: { data?: InstagramMedia[] };
  try {
    response = await metaGet('/me/media', accessToken, {
      fields: baseFields + ',like_count',
      limit: '12',
    }) as { data?: InstagramMedia[] };
  } catch {
    try {
      response = await metaGet('/me/media', accessToken, {
        fields: baseFields,
        limit: '12',
      }) as { data?: InstagramMedia[] };
    } catch (error) {
      // Instagram Login puede rechazar campos opcionales. Un último intento
      // con solo los campos mínimos distingue eso de la falta de permisos.
      const code = safeInstagramErrorCode(error);
      if (!/^IG_META_HTTP_400_CODE_(100|200)(?:_SUB_[0-9]+)?$/.test(code)) throw error;
      console.warn('INSTAGRAM_MINIMAL_FIELDS_RETRY', code);
      response = await metaGet('/me/media', accessToken, {
        fields: 'id,media_type,media_url,thumbnail_url,permalink,timestamp',
        limit: '12',
      }) as { data?: InstagramMedia[] };
    }
  }
  if (!Array.isArray(response.data)) throw new Error('Formato de publicaciones inválido.');
  const posts = response.data
    .filter(media => media && typeof media.id === 'string')
    .sort((a, b) => Date.parse(b.timestamp || '') - Date.parse(a.timestamp || ''))
    .flatMap((media): InstagramPost[] => {
      const imageUrl = media.media_type === 'VIDEO' ? media.thumbnail_url : media.media_url;
      if (!isPublicHttpsUrl(imageUrl) || !isPublicHttpsUrl(media.permalink)) return [];
      if (new URL(media.permalink).hostname !== 'www.instagram.com' &&
        new URL(media.permalink).hostname !== 'instagram.com') return [];
      return [{
        id: media.id!, imageUrl, permalink: media.permalink,
        isVideo: media.media_type === 'VIDEO',
        caption: (media.caption || 'Publicación de 13 Cut').slice(0, 180),
        likeCount: typeof media.like_count === 'number' &&
          Number.isFinite(media.like_count) && media.like_count >= 0
          ? Math.trunc(media.like_count) : null,
      }];
    })
    .slice(0, 12);
  if (!posts.length) {
    console.warn('INSTAGRAM_MEDIA_EMPTY', {received: response.data.length, usable: posts.length});
  }
  return posts;
}

// El caché compartido en Supabase sobrevive a cold starts y distintas instancias
// de Vercel. Guardar exclusivamente publicaciones públicas, nunca los tokens.
const SHARED_FRESH_MS = 20 * 60 * 1000;
const RETRY_AFTER_MS = 2 * 60 * 1000;
type SavedFeed = {posts:InstagramPost[];fetchedAt:number;checkedAt:number};

function validatedPosts(value:unknown):InstagramPost[] {
  if(!Array.isArray(value))return [];
  return value.slice(0,12).flatMap((item):InstagramPost[]=>{
    if(!item || typeof item !== 'object')return [];
    const post=item as Record<string,unknown>;
    if(typeof post.id!=='string'||post.id.length>120||
      !isPublicHttpsUrl(post.imageUrl)||!isPublicHttpsUrl(post.permalink))return [];
    const hostname=new URL(post.permalink).hostname;
    if(hostname!=='www.instagram.com'&&hostname!=='instagram.com')return [];
    return [{
      id:post.id,imageUrl:post.imageUrl,permalink:post.permalink,
      caption:typeof post.caption==='string'?post.caption.slice(0,180):'Publicación de 13 Cut',
      isVideo:post.isVideo===true,
      likeCount:typeof post.likeCount==='number'&&Number.isFinite(post.likeCount)&&post.likeCount>=0
        ?Math.trunc(post.likeCount):null,
    }];
  });
}

async function readSavedFeed():Promise<SavedFeed|null>{
  const {data,error}=await getSupabaseServer().from('instagram_feed_cache')
    .select('posts,fetched_at,checked_at').eq('shop_id',SHOP_UUID).maybeSingle();
  if(error)throw new Error('IG_FEED_CACHE_READ');
  if(!data)return null;
  return {
    posts:validatedPosts(data.posts),
    fetchedAt:data.fetched_at?Date.parse(data.fetched_at)||0:0,
    checkedAt:data.checked_at?Date.parse(data.checked_at)||0:0,
  };
}

export async function refreshInstagramFeedCache():Promise<InstagramPost[]> {
  if(pendingFeed)return pendingFeed;
  pendingFeed=(async()=>{
    let previous:SavedFeed|null=null;
    try {
      const db=getSupabaseServer();
      // El UPDATE condicional es un lock barato entre distintas funciones.
      // Meta puede tardar; reservar el intento durante dos minutos.
      const {data:claimed,error:claimError}=await db.from('instagram_feed_cache')
        .update({checked_at:new Date().toISOString()})
        .eq('shop_id',SHOP_UUID)
        .lt('checked_at',new Date(Date.now()-RETRY_AFTER_MS).toISOString())
        .select('shop_id').maybeSingle();
      if(claimError)throw new Error('IG_FEED_CACHE_CLAIM');
      if(!claimed)return (await readSavedFeed())?.posts||[];
      previous=await readSavedFeed();
      const posts=await fetchInstagramFeed();
      // Si Meta devolvió cero posts/error, conservar fotos anteriores.
      if(!posts.length)return previous?.posts||[];
      const {error:saveError}=await db.from('instagram_feed_cache')
        .update({posts,fetched_at:new Date().toISOString()})
        .eq('shop_id',SHOP_UUID);
      if(saveError)console.warn('INSTAGRAM_CACHE_WRITE_ERROR');
      feedCache={shop:SHOP_UUID,posts,expires:Date.now()+CACHE_MS};
      return posts;
    }catch(error){
      console.warn('INSTAGRAM_PUBLIC_FEED_ERROR',safeInstagramErrorCode(error));
      return previous?.posts||(await readSavedFeed().catch(()=>null))?.posts||[];
    }
  })();
  try{return await pendingFeed;}finally{pendingFeed=null;}
}

// Lectura rápida de Supabase. Si hay fotos guardadas, jamás esperar a Meta:
// la ruta agenda la renovación después de enviar la respuesta al navegador.
export async function getPublicInstagramSnapshot():Promise<{
  posts:InstagramPost[];refreshInBackground:boolean;
}>{
  if(feedCache?.shop===SHOP_UUID && feedCache.expires>Date.now())
    return {posts:feedCache.posts,refreshInBackground:false};
  const saved=await readSavedFeed();
  if(saved?.posts.length){
    feedCache={shop:SHOP_UUID,posts:saved.posts,expires:Date.now()+EMPTY_CACHE_MS};
    return {
      posts:saved.posts,
      refreshInBackground:Date.now()-saved.fetchedAt>SHARED_FRESH_MS &&
        Date.now()-saved.checkedAt>RETRY_AFTER_MS,
    };
  }
  // Primera carga sin cache persistido: una sola función intenta Meta.
  const posts=await refreshInstagramFeedCache();
  return {posts,refreshInBackground:false};
}

export async function getPublicInstagramFeed():Promise<InstagramPost[]>{
  return (await getPublicInstagramSnapshot()).posts;
}

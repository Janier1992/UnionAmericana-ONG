/**
 * Utilidades de servidor para hablar con Supabase por REST (sin SDK).
 * Variables de entorno (Hostinger):
 *   NEXT_PUBLIC_SUPABASE_URL        https://<proyecto>.supabase.co
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY   clave pública (anon / publishable)
 *   SUPABASE_SERVICE_ROLE_KEY       clave secreta (service_role / secret). SOLO servidor.
 *   SITE_URL                        (opcional) https://www.launionamericana.org
 */

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  serviceKey?: string;
}

export function getSupabaseConfig(): SupabaseConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !anonKey) return null;
  // Tolera URLs pegadas con comillas, espacios, barra final o con /rest/v1 al final
  const clean = url.trim().replace(/^["']|["']$/g, '').replace(/\/(rest|auth|storage)\/v1.*$/i, '').replace(/\/+$/, '');
  return { url: clean, anonKey: anonKey.trim(), serviceKey: serviceKey?.trim() || undefined };
}

const JWT_RE = /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/;

/**
 * Cabeceras de autenticación. `apikey` siempre va con la clave del proyecto.
 * `Authorization: Bearer` solo se envía si el valor es un JWT (sesión de usuario
 * o claves legacy): las claves nuevas `sb_publishable_` / `sb_secret_` no son JWT
 * y solo se aceptan en `apikey`.
 */
export function sbHeaders(apiKey: string, bearer?: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: apiKey };
  const b = bearer || apiKey;
  if (JWT_RE.test(b)) headers.Authorization = `Bearer ${b}`;
  return headers;
}

export const restUrl = (cfg: SupabaseConfig, path: string) => `${cfg.url}/rest/v1/${path}`;
export const storageObjectUrl = (cfg: SupabaseConfig, bucket: string, key: string) =>
  `${cfg.url}/storage/v1/object/${bucket}/${encodeURIComponent(key)}`;
export const storageReadUrl = (cfg: SupabaseConfig, bucket: string, key: string) =>
  `${cfg.url}/storage/v1/object/authenticated/${bucket}/${encodeURIComponent(key)}`;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Tablas que el panel admin puede leer/editar desde el cliente (lista blanca)
export const ADMIN_TABLES = ['contactos', 'voluntarios', 'donaciones', 'documentos_legales', 'contacts'] as const;
export const isAdminTable = (t: string) => (ADMIN_TABLES as readonly string[]).includes(t);

/**
 * Verifica en el servidor que el token pertenece a un administrador:
 * Supabase valida la firma y expiración (GET /auth/v1/user) y exigimos
 * app_metadata.role = 'admin'. Las acciones de servidor son endpoints públicos,
 * así que toda acción sensible debe llamar a esta función.
 */
export async function isAdminToken(token?: string): Promise<boolean> {
  const cfg = getSupabaseConfig();
  if (!cfg || !token || !JWT_RE.test(token)) return false;
  try {
    const res = await fetch(`${cfg.url}/auth/v1/user`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return false;
    const user = await res.json();
    return user?.app_metadata?.role === 'admin';
  } catch {
    return false;
  }
}

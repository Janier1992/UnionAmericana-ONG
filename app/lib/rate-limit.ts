import { headers } from 'next/headers';

/**
 * Límite de peticiones en memoria (por proceso de Node). Suficiente para frenar
 * spam y abuso básico en un solo servidor; si el sitio escala a varias instancias,
 * conviene moverlo a un almacén compartido (p. ej. Redis/Upstash).
 */
interface Bucket { count: number; reset: number }
const store = new Map<string, Bucket>();
let lastSweep = 0;

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();

  // Limpieza ocasional para que el mapa no crezca sin límite
  if (now - lastSweep > 60_000) {
    lastSweep = now;
    for (const [k, b] of store) if (b.reset <= now) store.delete(k);
  }

  const bucket = store.get(key);
  if (!bucket || bucket.reset <= now) {
    store.set(key, { count: 1, reset: now + windowMs });
    return { ok: true, retryAfterSec: 0 };
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    return { ok: false, retryAfterSec: Math.ceil((bucket.reset - now) / 1000) };
  }
  return { ok: true, retryAfterSec: 0 };
}

/** IP del cliente tras el proxy del hosting (mejor esfuerzo). */
export async function clientIp(): Promise<string> {
  try {
    const h = await headers();
    const real = h.get('x-real-ip');
    if (real) return real.trim();
    const fwd = h.get('x-forwarded-for');
    if (fwd) return fwd.split(',')[0].trim();
  } catch {
    // fuera de un contexto de petición
  }
  return 'desconocida';
}

'use server';

import { getSupabaseConfig } from '../lib/supabase';
import { rateLimit, clientIp } from '../lib/rate-limit';

/**
 * Recuperación de contraseña del portal admin con Supabase Auth.
 *
 *  1) POST /auth/v1/recover?redirect_to=…           { email }
 *     Supabase envía un correo con un ENLACE (plantilla por defecto) y, si la plantilla
 *     incluye {{ .Token }}, también un CÓDIGO numérico.
 *  2a) Enlace: Supabase redirige a /admin#access_token=…&type=recovery
 *      → resetPasswordWithToken(access_token, nueva)
 *  2b) Código: POST /auth/v1/verify { type:'recovery', email, token } → access_token
 *      → PUT /auth/v1/user { password }
 *
 * Seguridad:
 *  - `redirect_to` NUNCA se toma del cliente: sale de SITE_URL o del dominio oficial.
 *    (Además debe estar en Auth → URL Configuration → Redirect URLs de Supabase.)
 *  - La respuesta de "olvidé mi contraseña" es siempre genérica (no revela si el correo existe).
 */

type Result = { success: boolean; error?: string };

const CANONICAL_SITE = 'https://www.launionamericana.org';

function redirectUrl() {
  const site = (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || CANONICAL_SITE).replace(/\/$/, '');
  return `${site}/admin`;
}

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

function validatePassword(p: string): string | null {
  if (!p || p.length < 8) return 'La nueva contraseña debe tener al menos 8 caracteres.';
  return null;
}

async function call(path: string, init: { method: string; headers?: Record<string, string>; body?: unknown }) {
  const cfg = getSupabaseConfig();
  if (!cfg) throw new Error('config');
  const res = await fetch(`${cfg.url}${path}`, {
    method: init.method,
    headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json', ...init.headers },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  });
  let data: { access_token?: string; msg?: string; error_code?: string; message?: string } | null = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

// Paso 1: enviar el correo de recuperación
export async function requestPasswordReset(email: string): Promise<Result> {
  const clean = (email || '').trim().toLowerCase();
  if (!isEmail(clean)) return { success: false, error: 'Ingresa un correo electrónico válido.' };
  if (!getSupabaseConfig()) {
    return { success: false, error: 'La recuperación de contraseña no está disponible en este entorno.' };
  }
  const ip = await clientIp();
  if (!rateLimit(`reset:${ip}`, 5, 15 * 60_000).ok || !rateLimit(`reset-mail:${clean}`, 3, 60 * 60_000).ok) {
    return { success: false, error: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.' };
  }
  try {
    const r = await call(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirectUrl())}`, {
      method: 'POST',
      body: { email: clean },
    });
    if (r.status === 429 || r.data?.error_code === 'over_email_send_rate_limit') {
      return { success: false, error: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.' };
    }
    if (!r.ok && r.status >= 500) {
      console.error('recover falló:', r.status, r.data);
      return { success: false, error: 'No pudimos enviar el correo en este momento. Inténtalo más tarde.' };
    }
    // Respuesta genérica: no revelamos si el correo existe o no.
    return { success: true };
  } catch (e) {
    console.error('requestPasswordReset error:', e);
    return { success: false, error: 'No pudimos conectar con el servidor. Inténtalo más tarde.' };
  }
}

async function setNewPassword(accessToken: string, newPassword: string): Promise<Result> {
  const r = await call('/auth/v1/user', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: { password: newPassword },
  });
  if (r.ok) return { success: true };
  console.error('cambio de contraseña falló:', r.status, r.data?.error_code);
  if (r.data?.error_code === 'same_password') {
    return { success: false, error: 'La nueva contraseña debe ser diferente a la anterior.' };
  }
  if (r.data?.error_code === 'weak_password') {
    return { success: false, error: 'La contraseña es demasiado débil. Usa una más larga y variada.' };
  }
  return { success: false, error: 'No se pudo cambiar la contraseña. El código o enlace puede haber vencido.' };
}

// Paso 2 (código): canjear el código del correo y fijar la nueva contraseña
export async function resetPasswordWithCode(email: string, code: string, newPassword: string): Promise<Result> {
  const clean = (email || '').trim().toLowerCase();
  const otp = (code || '').replace(/\s/g, '');
  const pwdError = validatePassword(newPassword);
  if (!isEmail(clean)) return { success: false, error: 'Correo electrónico inválido.' };
  if (!/^\d{6,10}$/.test(otp)) return { success: false, error: 'El código debe tener entre 6 y 10 dígitos.' };
  if (pwdError) return { success: false, error: pwdError };
  if (!rateLimit(`otp:${await clientIp()}`, 10, 15 * 60_000).ok || !rateLimit(`otp-mail:${clean}`, 6, 15 * 60_000).ok) {
    return { success: false, error: 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.' };
  }
  try {
    const v = await call('/auth/v1/verify', { method: 'POST', body: { type: 'recovery', email: clean, token: otp } });
    const accessToken = v.data?.access_token;
    if (!v.ok || !accessToken) {
      return { success: false, error: 'Código inválido o vencido. Solicita uno nuevo.' };
    }
    return await setNewPassword(accessToken, newPassword);
  } catch (e) {
    console.error('resetPasswordWithCode error:', e);
    return { success: false, error: 'No pudimos conectar con el servidor. Inténtalo más tarde.' };
  }
}

// Paso 2 (enlace): el access_token llega en la URL tras abrir el enlace del correo
export async function resetPasswordWithToken(accessToken: string, newPassword: string): Promise<Result> {
  const pwdError = validatePassword(newPassword);
  if (!accessToken) return { success: false, error: 'Enlace inválido. Solicita uno nuevo.' };
  if (pwdError) return { success: false, error: pwdError };
  try {
    return await setNewPassword(accessToken, newPassword);
  } catch (e) {
    console.error('resetPasswordWithToken error:', e);
    return { success: false, error: 'No pudimos conectar con el servidor. Inténtalo más tarde.' };
  }
}

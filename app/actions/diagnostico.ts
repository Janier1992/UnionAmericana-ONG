'use server';

import { getSupabaseConfig, sbHeaders, isAdminToken } from '../lib/supabase';

export interface DiagItem {
  nombre: string;
  estado: 'ok' | 'error' | 'aviso';
  detalle: string;
}

const T = 8000;
const BUCKETS = ['hojas-de-vida', 'documentos-legales'];

async function req(url: string, init: RequestInit = {}) {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(T), cache: 'no-store' });
    let body = '';
    try { body = (await res.text()).slice(0, 300); } catch { /* sin cuerpo */ }
    return { status: res.status, ok: res.ok, body };
  } catch (e) {
    return { status: 0, ok: false, body: e instanceof Error ? e.name : 'sin conexión' };
  }
}

/**
 * Diagnóstico del sistema para el panel admin (solo con sesión de administrador).
 * No devuelve claves. Las pruebas de escritura usan un registro marcado "__diagnostico__"
 * que se borra de inmediato.
 */
export async function getSystemStatus(token: string): Promise<DiagItem[]> {
  if (!(await isAdminToken(token))) return [{ nombre: 'Acceso', estado: 'error', detalle: 'Sesión de administrador requerida.' }];

  const out: DiagItem[] = [];
  const add = (nombre: string, estado: DiagItem['estado'], detalle: string) => out.push({ nombre, estado, detalle });
  const cfg = getSupabaseConfig();

  // 1) Variables de entorno
  if (!cfg) {
    add('Variables de Supabase', 'error', 'Faltan NEXT_PUBLIC_SUPABASE_URL y/o NEXT_PUBLIC_SUPABASE_ANON_KEY (recuerda volver a desplegar tras cambiarlas).');
    return out;
  }
  add('Variables de Supabase', 'ok', `URL y clave pública configuradas${cfg.serviceKey ? ' · clave de servicio presente' : ''}.`);
  if (!cfg.serviceKey) add('Clave de servicio', 'error', 'Falta SUPABASE_SERVICE_ROLE_KEY: no se pueden subir hojas de vida ni documentos.');

  // 2) Auth
  const health = await req(`${cfg.url}/auth/v1/health`, { headers: { apikey: cfg.anonKey } });
  add('Supabase Auth', health.status === 200 ? 'ok' : 'error', health.status === 200 ? 'Responde correctamente.' : `Respuesta ${health.status || 'sin conexión'}. Revisa la URL y la clave.`);

  // 3) Tablas y columnas (con la clave de servicio)
  if (cfg.serviceKey) {
    const checks: [string, string][] = [
      ['contactos', 'id,nombre,email,tipo,pais,mensaje'],
      ['voluntarios', 'id,nombre,email,tipo,pais,mensaje,habilidades,estado,hoja_vida_key,hoja_vida_nombre'],
      ['donaciones', 'id,nombre,email,tipo,pais,mensaje,monto'],
      ['documentos_legales', 'id,titulo,storage_key,activo'],
    ];
    for (const [tabla, cols] of checks) {
      const r = await req(`${cfg.url}/rest/v1/${tabla}?select=${cols}&limit=1`, { headers: sbHeaders(cfg.serviceKey) });
      add(`Tabla ${tabla}`, r.ok ? 'ok' : 'error',
        r.ok ? 'Existe con todas las columnas necesarias.'
          : r.body.includes('monto') ? 'Falta la columna "monto": ejecuta supabase/02_parche_documentos_publicos_y_monto.sql.'
          : `Error ${r.status}: ${r.body.slice(0, 160)}`);
    }

    // 4) Un visitante (clave pública) puede registrar solicitudes
    for (const [tabla, payload] of [
      ['voluntarios', { nombre: '__diagnostico__', email: 'diagnostico@ejemplo.org', tipo: 'voluntario', estado: 'Nuevo', habilidades: 'prueba' }],
      ['contactos', { nombre: '__diagnostico__', email: 'diagnostico@ejemplo.org', tipo: 'contacto' }],
    ] as const) {
      const ins = await req(`${cfg.url}/rest/v1/${tabla}`, {
        method: 'POST',
        headers: { ...sbHeaders(cfg.anonKey), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(payload),
      });
      add(`Registro público en ${tabla}`, ins.ok ? 'ok' : 'error',
        ins.ok ? 'Un visitante puede guardar solicitudes.' : `Rechazado (${ins.status}): ${ins.body.slice(0, 160)} — revisa las políticas RLS y los permisos.`);
      await req(`${cfg.url}/rest/v1/${tabla}?nombre=eq.__diagnostico__`, { method: 'DELETE', headers: sbHeaders(cfg.serviceKey) });
    }

    // 5) Buckets y subida
    for (const b of BUCKETS) {
      const r = await req(`${cfg.url}/storage/v1/bucket/${b}`, { headers: sbHeaders(cfg.serviceKey) });
      if (!r.ok) { add(`Bucket ${b}`, 'error', r.status === 404 || r.body.includes('not found') ? 'No existe: créalo en Storage (privado).' : `Error ${r.status}: ${r.body.slice(0, 120)}`); continue; }
      const up = await req(`${cfg.url}/storage/v1/object/${b}/__diagnostico__.txt`, {
        method: 'POST', headers: { ...sbHeaders(cfg.serviceKey), 'Content-Type': 'text/plain', 'x-upsert': 'true' }, body: 'prueba',
      });
      await req(`${cfg.url}/storage/v1/object/${b}/__diagnostico__.txt`, { method: 'DELETE', headers: sbHeaders(cfg.serviceKey) });
      // Para la hoja de vida: misma subida que hace el formulario (PDF real de ~1,2 MB, clave UUID.pdf)
      if (b === 'hojas-de-vida' && up.ok) {
        const key = `${crypto.randomUUID()}.pdf`;
        const sim = await req(`${cfg.url}/storage/v1/object/${b}/${key}`, {
          method: 'POST',
          headers: { ...sbHeaders(cfg.serviceKey), 'Content-Type': 'application/pdf', 'x-upsert': 'false' },
          body: new Uint8Array(1_200_000),
        });
        await req(`${cfg.url}/storage/v1/object/${b}/${key}`, { method: 'DELETE', headers: sbHeaders(cfg.serviceKey) });
        add('Subida de hoja de vida (PDF de 1,2 MB)', sim.ok ? 'ok' : 'error',
          sim.ok ? 'Se aceptó un PDF de 1,2 MB.' : `Supabase respondió ${sim.status}: ${sim.body.slice(0, 220)} — revisa en Storage → ${b} → Edit bucket el límite de tamaño y los tipos permitidos.`);
      }
      const publico = /"public"\s*:\s*true/.test(r.body);
      add(`Bucket ${b}`, up.ok ? (publico ? 'aviso' : 'ok') : 'error',
        up.ok ? (publico ? 'Funciona, pero es PÚBLICO: debería ser privado.' : 'Existe, es privado y permite subir archivos.') : `No se pudo subir (${up.status}): ${up.body.slice(0, 120)}`);
    }
  }

  // 6) Resend
  const rk = process.env.RESEND_API_KEY;
  if (!rk) {
    add('Resend (correo)', 'error', 'Falta RESEND_API_KEY: no se enviará ningún correo.');
  } else {
    const verified = process.env.RESEND_VERIFIED_DOMAIN === 'true';
    const dom = await req(`${process.env.RESEND_BASE_URL || 'https://api.resend.com'}/domains`, { headers: { Authorization: `Bearer ${rk}` } });
    let detalle = '';
    let estado: DiagItem['estado'] = 'ok';
    if (dom.status === 401 || dom.body.includes('restricted')) {
      detalle = 'La clave es de solo envío (no puede listar dominios); usa "Enviar correo de prueba" para validarla.';
      estado = 'aviso';
    } else if (dom.ok) {
      try {
        const list: { name: string; status: string }[] = JSON.parse(dom.body.length >= 300 ? '[]' : dom.body)?.data || [];
        detalle = list.length ? `Dominios: ${list.map((d) => `${d.name} (${d.status})`).join(', ')}.` : 'Clave válida.';
        if (list.length && !list.some((d) => d.status === 'verified')) estado = 'error';
      } catch { detalle = 'Clave válida.'; }
    } else {
      detalle = `Resend respondió ${dom.status}.`;
      estado = 'error';
    }
    add('Resend (correo)', estado, detalle);
    add('Remitente de los correos', verified ? 'ok' : 'error',
      verified ? 'Se envía desde gerencia@launionamericana.org.'
        : 'RESEND_VERIFIED_DOMAIN no es "true": se envía desde onboarding@resend.dev y Resend SOLO entrega a la cuenta dueña de la clave. Verifica el dominio en Resend y pon RESEND_VERIFIED_DOMAIN=true.');
  }

  return out;
}

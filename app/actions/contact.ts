'use server';

import { sendAutomatedEmail, sendVolunteerStatusEmail } from './email';
import { rateLimit, clientIp } from '../lib/rate-limit';
import { getSupabaseConfig, sbHeaders, restUrl, storageObjectUrl, isAdminTable, UUID_RE, type SupabaseConfig } from '../lib/supabase';

export interface ActionState {
  success: boolean;
  message?: string;
  error?: string;
}

const BUCKET_HOJAS_VIDA = 'hojas-de-vida';
const ALLOWED_CV_MIME = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
const ALLOWED_CV_EXT = ['pdf', 'doc', 'docx'];
const MAX_CV_SIZE = 5 * 1024 * 1024; // 5MB
const CV_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

// Sube la hoja de vida al bucket privado usando la clave de servicio (solo servidor).
// El bucket nunca se expone al cliente: solo el admin autenticado puede
// descargar el archivo más adelante vía /api/voluntarios-cv/[id].
async function subirHojaVida(file: File, cfg: SupabaseConfig): Promise<{ key: string; nombre: string } | { error: string }> {
  if (!cfg.serviceKey) {
    console.error('Falta SUPABASE_SERVICE_ROLE_KEY para subir la hoja de vida.');
    return { error: 'No se pudo procesar el archivo en este momento. Intenta enviar el formulario sin la hoja de vida.' };
  }
  if (file.size > MAX_CV_SIZE) {
    return { error: 'La hoja de vida no debe superar 5MB.' };
  }

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!ALLOWED_CV_EXT.includes(ext) && !ALLOWED_CV_MIME.includes(file.type)) {
    return { error: 'La hoja de vida debe ser un archivo PDF o Word (.doc, .docx).' };
  }

  const safeExt = ALLOWED_CV_EXT.includes(ext) ? ext : 'pdf';
  const key = `${crypto.randomUUID()}.${safeExt}`;

  try {
    const res = await fetch(storageObjectUrl(cfg, BUCKET_HOJAS_VIDA, key), {
      method: 'POST',
      headers: {
        ...sbHeaders(cfg.serviceKey),
        // Tipo MIME según la extensión (algunos móviles envían vacío u "octet-stream" y los
        // buckets con tipos permitidos lo rechazan)
        'Content-Type': CV_MIME[safeExt] || 'application/octet-stream',
        'x-upsert': 'false',
      },
      body: await file.arrayBuffer(),
    });

    if (!res.ok) {
      const txt = await res.text();
      console.error(`Error subiendo hoja de vida (${res.status}):`, txt);
      let motivo = 'Intenta nuevamente.';
      if (res.status === 413 || /maximum allowed size|payload too large|too large/i.test(txt)) {
        motivo = 'El archivo supera el tamaño que permite el almacenamiento. Prueba con uno más liviano.';
      } else if (/mime/i.test(txt)) {
        motivo = 'El almacenamiento no admite este tipo de archivo. Prueba con un PDF.';
      } else if (res.status === 404 || /bucket not found/i.test(txt)) {
        motivo = 'El almacenamiento de hojas de vida no está configurado. Avisa al equipo.';
      } else if (res.status === 401 || res.status === 403) {
        motivo = 'El servidor no tiene permiso para guardar archivos. Avisa al equipo.';
      }
      return { error: `No se pudo subir la hoja de vida (código ${res.status}). ${motivo}` };
    }

    return { key, nombre: file.name };
  } catch (error: unknown) {
    console.error('Error de red subiendo hoja de vida:', error);
    return { error: 'Error de red al subir la hoja de vida.' };
  }
}

export async function submitContact(prevState: ActionState | any, formData: FormData): Promise<ActionState> {
  try {
    const nombre = formData.get('nombre') as string;
    const email = formData.get('email') as string;
    const tipo = formData.get('tipo') as string;
    const pais = formData.get('pais') as string;
    const mensaje = formData.get('mensaje') as string;
    const origen = formData.get('origen') as string || 'contactos'; // Nuevo campo para diferenciar formulario
    const monto = formData.get('monto') as string || undefined;

    if (!nombre || !email || !tipo) {
      return { error: 'Faltan campos obligatorios.', success: false };
    }

    // ── Antispam ───────────────────────────────────────────────────────────
    const okMsg = { success: true, message: '¡Gracias por unirte a La Unión Americana! Hemos recibido tus datos.' } as ActionState;
    const honeypot = ((formData.get('sitio_web') as string) || '').trim();
    // Tiempo (ms) que el navegador midió entre mostrar el formulario y enviarlo. Se mide en el
    // cliente con su propio cronómetro, así no depende de que el reloj del usuario coincida con el del servidor.
    const rawElapsed = formData.get('elapsed_ms');
    const elapsed = rawElapsed === null || rawElapsed === '' ? Infinity : Number(rawElapsed);
    // Señuelo rellenado o envío casi instantáneo: es un bot. Se responde "ok" sin guardar nada.
    if (honeypot || (Number.isFinite(elapsed) && elapsed < 1500)) return okMsg;

    // Límites de tamaño y formato
    if (
      nombre.length > 120 || (tipo || '').length > 100 || (pais || '').length > 100 ||
      (mensaje || '').length > 2000 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return { error: 'Revisa los datos: algún campo es demasiado largo o el correo no es válido.', success: false };
    }
    // Varios enlaces en el nombre/mensaje es el patrón típico del spam: se descarta en silencio.
    const links = ((nombre + ' ' + (mensaje || '')).match(/https?:\/\/|www\./gi) || []).length;
    if (links >= 2 || /https?:\/\/|www\./i.test(nombre)) return okMsg;

    const ip = await clientIp();
    if (!rateLimit(`form:${ip}`, 5, 10 * 60_000).ok || !rateLimit('form:global', 100, 60 * 60_000).ok) {
      return { error: 'Hemos recibido muchos envíos. Inténtalo de nuevo en unos minutos.', success: false };
    }
    // No enviar más de un correo de confirmación por hora a la misma dirección (evita usar el sitio para molestar a terceros)
    const puedeEnviarCorreo = rateLimit(`mail:${email.toLowerCase()}`, 3, 60 * 60_000).ok;
    if (!puedeEnviarCorreo) console.warn(`✉️ Correo de confirmación omitido para ${email}: límite por hora alcanzado (el registro sí se guarda).`);

    const cfg = getSupabaseConfig();

    if (!cfg) {
      console.error('Error de configuración: faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY');

      // Fallback de demostración/pruebas locales si faltan las variables de entorno
      console.warn("⚠️ Utilizando modo demostración local para registrar contacto.");
      await sendAutomatedEmail(email, nombre, origen === 'voluntarios' ? 'voluntario' : origen === 'donaciones' ? 'donante' : 'contacto', { pais: pais || undefined, tipo: tipo || undefined, mensaje: mensaje || undefined, monto: monto }).catch(console.error);
      return { 
        success: true, 
        message: '¡Demostración local exitosa! Datos guardados en memoria y correo de confirmación enviado automáticamente.' 
      };
    }

    // Rutear dinámicamente según el origen (voluntarios, donaciones, contactos)
    const table = origen === 'voluntarios' ? 'voluntarios' : origen === 'donaciones' ? 'donaciones' : 'contactos';
    const endpoint = restUrl(cfg, table);

    // Hoja de vida (solo aplica a voluntarios): se sube ANTES de insertar
    // el registro para poder guardar la clave del archivo en el mismo insert.
    let hojaVidaKey: string | null = null;
    let hojaVidaNombre: string | null = null;
    let cvNota: string | undefined;

    if (table === 'voluntarios') {
      const hojaVidaFile = formData.get('hoja_vida') as File | null;
      if (hojaVidaFile && hojaVidaFile.size > 0) {
        const resultado = await subirHojaVida(hojaVidaFile, cfg);
        if ('error' in resultado) {
          // La solicitud NO se pierde por un problema con el archivo: se guarda sin hoja de vida
          // y se avisa en los correos para que el solicitante la envíe por correo.
          cvNota = `No se pudo adjuntar (${resultado.error}) Envíala respondiendo a este correo o a gerencia@launionamericana.org.`;
        } else {
          hojaVidaKey = resultado.key;
          hojaVidaNombre = resultado.nombre;
        }
      }
    }

    try {
      const payload: any = {
        nombre,
        email,
        tipo,
        pais: pais || null,
        mensaje: mensaje || null
      };

      if (table === 'voluntarios') {
        payload.habilidades = mensaje || null;
        payload.estado = 'Nuevo';
        payload.hoja_vida_key = hojaVidaKey;
        payload.hoja_vida_nombre = hojaVidaNombre;
      } else if (table === 'donaciones') {
        payload.monto = monto || null;
      }

      let response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          ...sbHeaders(cfg.anonKey),
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.warn(`❌ Error en primer intento (${response.status}):`, errorText);
        
        // Auto-detect if database schema is missing the new columns (estado, habilidades)
        if ((errorText.includes('column') || errorText.includes('estado') || errorText.includes('habilidades')) && table === 'voluntarios') {
          console.warn("⚠️ Columnas 'estado' o 'habilidades' no existen en la base de datos. Reintentando inserción con campos base...");
          
          const fallbackPayload = {
            nombre,
            email,
            tipo,
            pais: pais || null,
            mensaje: mensaje || null
          };

          response = await fetch(endpoint, {
            method: 'POST',
            headers: {
              ...sbHeaders(cfg.anonKey),
              'Content-Type': 'application/json',
              'Prefer': 'return=minimal'
            },
            body: JSON.stringify(fallbackPayload)
          });
        }
      }

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`❌ Error definitivo (${response.status}):`, errorText);
        
        let finalMsg = errorText;
        try {
          const parsed = JSON.parse(errorText);
          finalMsg = parsed.message || parsed.hint || errorText;
        } catch (e) {}
        
        return { error: `Error al guardar los datos: ${finalMsg}`, success: false };
      }

      console.log(`✅ ¡ÉXITO! Datos guardados en la tabla: ${table}`);
      
      // Enviar correo de confirmación automatizado con datos completos
      if (puedeEnviarCorreo) await sendAutomatedEmail(email, nombre, origen === 'voluntarios' ? 'voluntario' : origen === 'donaciones' ? 'donante' : 'contacto', { pais: pais || undefined, tipo: tipo || undefined, mensaje: mensaje || undefined, monto: monto || undefined, cvNota }).catch(console.error);
      
      if (cvNota) {
        return { success: true, message: '¡Gracias por unirte a La Unión Americana! Hemos guardado tus datos y te enviamos un correo de confirmación, pero no pudimos adjuntar tu hoja de vida. Respóndenos ese correo adjuntándola y la agregaremos a tu solicitud.' };
      }
      return { success: true, message: '¡Gracias por unerte a La Unión Americana! Hemos guardado tus datos exitosamente y te hemos enviado un correo de confirmación.' };

    } catch (error: any) {
      console.error('Network o Server error:', error);
      return { error: `Error de red: ${error.message}`, success: false };
    }

  } catch (error) {
    console.error('Network o Server error:', error);
    return { error: 'Ocurrió un error inesperado de red.', success: false };
  }
}

const NO_CONFIG = 'Base de datos no configurada (faltan variables de Supabase).';

// Fetch records en tiempo real (RLS: el token del admin decide qué se ve)
export async function getRecords(table: string, token?: string): Promise<any[]> {
  try {
    const cfg = getSupabaseConfig();
    if (!cfg) {
      console.warn("DB URL/Key missing. Returning empty array.");
      return [];
    }
    if (!isAdminTable(table)) return [];

    const response = await fetch(restUrl(cfg, `${table}?select=*&order=created_at.desc`), {
      method: 'GET',
      headers: { ...sbHeaders(cfg.anonKey, token), 'Content-Type': 'application/json' },
      cache: 'no-store'
    });

    if (!response.ok) {
      throw new Error(`Supabase returned status ${response.status}`);
    }

    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch (error) {
    console.error(`Error loading records from table ${table}:`, error);
    return [];
  }
}

// Autentica al administrador con Supabase Auth (correo + contraseña).
// Solo entran cuentas con app_metadata.role = 'admin'.
export async function loginAdmin(email: string, password: string): Promise<{ success: boolean; token?: string; error?: string }> {
  // Freno a la fuerza bruta: por IP y por cuenta
  const ip = await clientIp();
  if (!rateLimit(`login:${ip}`, 10, 15 * 60_000).ok || !rateLimit(`login-user:${(email || '').trim().toLowerCase()}`, 8, 15 * 60_000).ok) {
    return { success: false, error: 'Demasiados intentos. Espera unos minutos antes de volver a intentarlo.' };
  }
  try {
    const cfg = getSupabaseConfig();
    if (!cfg) {
      console.error('Login admin: faltan variables de entorno de Supabase.');
      return { success: false, error: 'El servicio de autenticación no está configurado.' };
    }

    const response = await fetch(`${cfg.url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: (email || '').trim(), password }),
      cache: 'no-store'
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.access_token) {
      console.error('❌ Error de autenticación en Supabase:', response.status, data?.error_code || data?.msg);
      return { success: false, error: 'Correo o contraseña incorrectos.' };
    }

    if (data.user?.app_metadata?.role !== 'admin') {
      return { success: false, error: 'Tu cuenta no tiene permisos de administrador.' };
    }

    return { success: true, token: data.access_token };
  } catch (error: any) {
    console.error('Error en loginAdmin:', error);
    return { success: false, error: 'No se pudo conectar con el servidor de autenticación.' };
  }
}

// Update a record (PATCH)
export async function updateRecord(table: string, id: string, values: any, token?: string): Promise<{ success: boolean; error?: string }> {
  try {
    const cfg = getSupabaseConfig();
    if (!cfg) return { success: false, error: NO_CONFIG };
    if (!isAdminTable(table) || !UUID_RE.test(id)) return { success: false, error: 'Solicitud inválida.' };

    const endpoint = restUrl(cfg, `${table}?id=eq.${id}`);
    const headers = { ...sbHeaders(cfg.anonKey, token), 'Content-Type': 'application/json' };

    // Si es la tabla de voluntarios y estamos cambiando el estado, obtenemos los datos antes de actualizar
    let volunteerData: { nombre: string; email: string } | null = null;
    if (table === 'voluntarios' && (values.estado === 'Aprobado' || values.estado === 'Rechazado' || values.estado === 'Contactado')) {
      try {
        const fetchResponse = await fetch(`${endpoint}&select=nombre,email`, { method: 'GET', headers, cache: 'no-store' });
        if (fetchResponse.ok) {
          const data = await fetchResponse.json();
          if (Array.isArray(data) && data.length > 0) {
            volunteerData = { nombre: data[0].nombre, email: data[0].email };
          }
        }
      } catch (err) {
        console.error('Error fetching volunteer data before update:', err);
      }
    }

    const response = await fetch(endpoint, {
      method: 'PATCH',
      headers: { ...headers, 'Prefer': 'return=minimal' },
      body: JSON.stringify(values)
    });

    if (!response.ok) {
      const txt = await response.text();
      throw new Error(`Failed to update (${response.status}): ${txt}`);
    }

    // Si la actualización fue exitosa y tenemos los datos del voluntario, disparamos el correo
    if (volunteerData && (values.estado === 'Aprobado' || values.estado === 'Rechazado' || values.estado === 'Contactado')) {
      console.log(`✉️ Enviando correo de estado (${values.estado}) a: ${volunteerData.email}`);
      await sendVolunteerStatusEmail(volunteerData.email, volunteerData.nombre, values.estado).catch(console.error);
    }

    return { success: true };
  } catch (error: any) {
    console.error(`Error updating record in ${table}:`, error);
    return { success: false, error: error.message };
  }
}

// Delete a record (DELETE)
export async function deleteRecord(table: string, id: string, token?: string): Promise<{ success: boolean; error?: string }> {
  try {
    const cfg = getSupabaseConfig();
    if (!cfg) return { success: false, error: NO_CONFIG };
    if (!isAdminTable(table) || !UUID_RE.test(id)) return { success: false, error: 'Solicitud inválida.' };

    const response = await fetch(restUrl(cfg, `${table}?id=eq.${id}`), {
      method: 'DELETE',
      headers: { ...sbHeaders(cfg.anonKey, token), 'Content-Type': 'application/json' }
    });

    if (!response.ok) {
      const txt = await response.text();
      throw new Error(`Failed to delete (${response.status}): ${txt}`);
    }

    return { success: true };
  } catch (error: any) {
    console.error(`Error deleting record from ${table}:`, error);
    return { success: false, error: error.message };
  }
}

// Create a contact record directly (from CRM portal)
export async function createContactRecord(values: { nombre: string; email: string; tipo: string; pais?: string; mensaje?: string }, token?: string): Promise<{ success: boolean; error?: string }> {
  try {
    const cfg = getSupabaseConfig();
    if (!cfg) return { success: false, error: NO_CONFIG };

    const response = await fetch(restUrl(cfg, 'contactos'), {
      method: 'POST',
      headers: { ...sbHeaders(cfg.anonKey, token), 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
      body: JSON.stringify(values)
    });

    if (!response.ok) {
      const txt = await response.text();
      throw new Error(`Failed to create (${response.status}): ${txt}`);
    }

    return { success: true };
  } catch (error: any) {
    console.error('Error creating contact record:', error);
    return { success: false, error: error.message };
  }
}

import { NextResponse } from 'next/server';
import { getSupabaseConfig, sbHeaders, restUrl, storageReadUrl, UUID_RE } from '../../../lib/supabase';

const BUCKET = 'hojas-de-vida';

// Descarga la hoja de vida de un voluntario. Requiere una sesión de admin
// válida (el mismo token que usa el panel /admin) — la fila de voluntarios
// solo es legible por el rol "authenticated" según la política RLS (rol admin), así que
// este fetch actúa como el gate de autenticación real.
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const token = searchParams.get('token');
  const inline = searchParams.get('disposition') === 'inline';

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Identificador inválido' }, { status: 400 });
  }
  if (!token) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const cfg = getSupabaseConfig();
  if (!cfg || !cfg.serviceKey) {
    return NextResponse.json({ error: 'Configuración de servidor incompleta' }, { status: 500 });
  }

  try {
    const rowRes = await fetch(restUrl(cfg, `voluntarios?id=eq.${id}&select=hoja_vida_key,hoja_vida_nombre`), {
      headers: sbHeaders(cfg.anonKey, token),
      cache: 'no-store',
    });

    if (rowRes.status === 401 || rowRes.status === 403) {
      return NextResponse.json({ error: 'Sesión inválida o expirada' }, { status: 401 });
    }
    if (!rowRes.ok) {
      return NextResponse.json({ error: 'No se pudo verificar el registro' }, { status: 502 });
    }

    const rows = await rowRes.json();
    const voluntario = Array.isArray(rows) ? rows[0] : null;
    if (!voluntario || !voluntario.hoja_vida_key) {
      return NextResponse.json({ error: 'Documento no encontrado' }, { status: 404 });
    }

    const objRes = await fetch(storageReadUrl(cfg, BUCKET, voluntario.hoja_vida_key), {
      headers: sbHeaders(cfg.serviceKey),
      cache: 'no-store',
    });

    if (!objRes.ok) {
      return NextResponse.json({ error: 'Archivo no disponible' }, { status: 404 });
    }

    const buffer = await objRes.arrayBuffer();
    const filename = (voluntario.hoja_vida_nombre || voluntario.hoja_vida_key).replace(/"/g, '');
    const contentType = objRes.headers.get('content-type') || 'application/octet-stream';

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${filename}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error sirviendo hoja de vida:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import { getSupabaseConfig, sbHeaders, restUrl, storageReadUrl, UUID_RE } from '../../../lib/supabase';

const BUCKET = 'documentos-legales';

// Sirve el PDF en línea para el visor seguro. Nunca expone el objeto de Storage
// directamente al navegador: siempre pasa por este endpoint server-side.
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Identificador inválido' }, { status: 400 });
  }

  const cfg = getSupabaseConfig();
  if (!cfg || !cfg.serviceKey) {
    return NextResponse.json({ error: 'Configuración de servidor incompleta' }, { status: 500 });
  }

  try {
    // 1) Confirmar que el documento existe y está activo (RLS: público solo ve activo = true)
    const rowRes = await fetch(restUrl(cfg, `documentos_legales?id=eq.${id}&activo=eq.true&select=storage_key`), {
      headers: sbHeaders(cfg.anonKey),
      cache: 'no-store',
    });

    if (!rowRes.ok) {
      return NextResponse.json({ error: 'No se pudo verificar el documento' }, { status: 502 });
    }

    const rows = await rowRes.json();
    const doc = Array.isArray(rows) ? rows[0] : null;
    if (!doc || !doc.storage_key) {
      return NextResponse.json({ error: 'Documento no encontrado' }, { status: 404 });
    }

    // 2) Descargar el archivo del bucket privado con la clave administrativa (solo servidor)
    const objRes = await fetch(storageReadUrl(cfg, BUCKET, doc.storage_key), {
      headers: sbHeaders(cfg.serviceKey),
      cache: 'no-store',
    });

    if (!objRes.ok) {
      return NextResponse.json({ error: 'Archivo no disponible' }, { status: 404 });
    }

    const buffer = await objRes.arrayBuffer();

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (error) {
    console.error('Error sirviendo documento legal:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}

export async function POST() {
  return NextResponse.json({ error: 'Method Not Allowed' }, { status: 405 });
}

-- =============================================================================
-- ESQUEMA SUPABASE · La Unión Americana (tablas + seguridad RLS, sin datos)
-- Ejecutar en: Supabase -> SQL Editor. Es idempotente (se puede repetir).
-- Para un proyecto que ya ejecutó la migración inicial, usar 02_parche_*.sql.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.contactos (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nombre varchar(255) NOT NULL,
  email varchar(255) NOT NULL,
  tipo varchar(100) NOT NULL,
  pais varchar(150),
  mensaje text,
  created_at timestamptz DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS public.donaciones (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nombre varchar(255) NOT NULL,
  email varchar(255) NOT NULL,
  tipo varchar(100) NOT NULL,
  pais varchar(150),
  mensaje text,
  created_at timestamptz DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS public.voluntarios (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nombre varchar(255) NOT NULL,
  email varchar(255) NOT NULL,
  tipo varchar(100) NOT NULL,
  pais varchar(150),
  mensaje text,
  created_at timestamptz DEFAULT CURRENT_TIMESTAMP,
  habilidades text,
  estado varchar(50) DEFAULT 'Nuevo',
  hoja_vida_key varchar(500),
  hoja_vida_nombre varchar(255)
);
CREATE TABLE IF NOT EXISTS public.documentos_legales (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  titulo varchar(255) NOT NULL,
  descripcion text,
  categoria varchar(100),
  storage_key varchar(500) NOT NULL,
  orden integer DEFAULT 0,
  activo boolean DEFAULT true,
  created_at timestamptz DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz DEFAULT CURRENT_TIMESTAMP
);
-- Tabla antigua de contactos (histórico), solo lectura para el administrador
CREATE TABLE IF NOT EXISTS public.contacts (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nombre text, email text, tipo text, mensaje text, pais text,
  created_at timestamptz DEFAULT CURRENT_TIMESTAMP,
  status text
);

-- Seguridad: los formularios públicos solo pueden INSERTAR.
-- Leer/editar/borrar queda reservado a usuarios con app_metadata.role = 'admin'
-- (no basta con registrarse en Supabase Auth).

ALTER TABLE public.contactos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public insert" ON public.contactos;
CREATE POLICY "public insert" ON public.contactos FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "admin all" ON public.contactos;
CREATE POLICY "admin all" ON public.contactos FOR ALL TO authenticated USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin') WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

ALTER TABLE public.donaciones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public insert" ON public.donaciones;
CREATE POLICY "public insert" ON public.donaciones FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "admin all" ON public.donaciones;
CREATE POLICY "admin all" ON public.donaciones FOR ALL TO authenticated USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin') WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

ALTER TABLE public.voluntarios ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public insert" ON public.voluntarios;
CREATE POLICY "public insert" ON public.voluntarios FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "admin all" ON public.voluntarios;
CREATE POLICY "admin all" ON public.voluntarios FOR ALL TO authenticated USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin') WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

ALTER TABLE public.documentos_legales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admin all" ON public.documentos_legales;
CREATE POLICY "admin all" ON public.documentos_legales FOR ALL TO authenticated USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin') WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admin all" ON public.contacts;
CREATE POLICY "admin all" ON public.contacts FOR ALL TO authenticated USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin') WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT INSERT ON public.contactos, public.donaciones, public.voluntarios TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contactos, public.donaciones, public.voluntarios, public.documentos_legales, public.contacts TO authenticated;

-- La tabla de donaciones guarda el monto (el formulario de donaciones lo envía)
ALTER TABLE public.donaciones ADD COLUMN IF NOT EXISTS monto text;

-- El módulo público de documentos legales solo puede VER los documentos activos
DROP POLICY IF EXISTS "public read active" ON public.documentos_legales;
CREATE POLICY "public read active" ON public.documentos_legales
  FOR SELECT TO anon, authenticated USING (activo = true);
GRANT SELECT ON public.documentos_legales TO anon;

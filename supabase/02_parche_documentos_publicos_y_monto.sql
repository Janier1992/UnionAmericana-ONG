-- =============================================================================
-- PARCHE para proyectos Supabase que ya ejecutaron la migración inicial.
-- Ejecutar UNA vez en: Supabase -> SQL Editor.
-- =============================================================================

-- La tabla de donaciones guarda el monto (el formulario de donaciones lo envía)
ALTER TABLE public.donaciones ADD COLUMN IF NOT EXISTS monto text;

-- El módulo público de documentos legales solo puede VER los documentos activos
DROP POLICY IF EXISTS "public read active" ON public.documentos_legales;
CREATE POLICY "public read active" ON public.documentos_legales
  FOR SELECT TO anon, authenticated USING (activo = true);
GRANT SELECT ON public.documentos_legales TO anon;

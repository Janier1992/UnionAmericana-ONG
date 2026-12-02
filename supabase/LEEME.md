# Supabase · La Unión Americana

Orden de configuración de un proyecto nuevo:

1. **SQL Editor**: ejecutar `01_esquema.sql` (tablas, seguridad RLS y política pública de documentos).
   - Si el proyecto ya ejecutó la migración inicial, ejecutar solo `02_parche_documentos_publicos_y_monto.sql`.
2. **Authentication → Users**: crear el/los administradores y marcarlos:
   `UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}' WHERE email = 'CORREO';`
3. **Authentication → Sign In / Providers**: desactivar "Allow new users to sign up".
4. **Authentication → URL Configuration**: Site URL `https://www.launionamericana.org` y en *Redirect URLs*
   agregar `https://www.launionamericana.org/admin` (necesario para el enlace de recuperación de contraseña).
5. **Authentication → Email Templates → Reset Password** (opcional): agregar el código numérico además del enlace,
   por ejemplo `Tu código: {{ .Token }}`. El portal acepta enlace o código.
6. **Authentication → Sessions/JWT**: subir "JWT expiry" (p. ej. 28800 = 8 h); por defecto la sesión del panel dura 1 h.
7. **Storage**: crear dos buckets **privados**: `hojas-de-vida` y `documentos-legales`.
8. **Correo de Supabase** (recomendado): configurar SMTP propio (p. ej. Resend) en Authentication → SMTP Settings.
   El correo integrado de Supabase permite muy pocos envíos por hora.
9. Variables de entorno del despliegue: ver `.env.example` en la raíz.

'use client';

import { useEffect, useRef } from 'react';

/**
 * Campos invisibles antispam para los formularios públicos:
 *  - `sitio_web`: señuelo (honeypot). Las personas no lo ven; los bots lo rellenan.
 *  - `elapsed_ms`: milisegundos entre mostrar el formulario y enviarlo, medidos en el navegador
 *    (cronómetro propio, inmune a relojes desajustados). Un envío casi instantáneo es de un bot.
 * El servidor los revisa en submitContact.
 */
export default function AntiSpamFields() {
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const form = holder.current?.closest('form');
    if (!form) return;
    const start = performance.now();
    // El evento `formdata` se dispara justo al construir los datos del envío
    const onFormData = (e: FormDataEvent) => {
      e.formData.set('elapsed_ms', String(Math.round(performance.now() - start)));
    };
    form.addEventListener('formdata', onFormData);
    return () => form.removeEventListener('formdata', onFormData);
  }, []);

  return (
    <div
      ref={holder}
      aria-hidden="true"
      style={{ position: 'absolute', left: '-10000px', top: 'auto', width: '1px', height: '1px', overflow: 'hidden' }}
    >
      <label htmlFor="sitio_web">Déjalo en blanco</label>
      <input type="text" id="sitio_web" name="sitio_web" tabIndex={-1} autoComplete="off" defaultValue="" />
    </div>
  );
}

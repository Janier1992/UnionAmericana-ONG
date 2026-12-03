'use client';

import { useEffect, useState } from 'react';

/**
 * Campos invisibles antispam para los formularios públicos:
 *  - `sitio_web`: señuelo (honeypot). Las personas no lo ven; los bots lo rellenan.
 *  - `ts`: momento en que se mostró el formulario. Un envío casi instantáneo es de un bot.
 * El servidor los revisa en submitContact.
 */
export default function AntiSpamFields() {
  const [ts, setTs] = useState('');
  useEffect(() => {
    // Se fija tras montar (no en el render) para no desajustar la hidratación del servidor
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTs(String(Date.now()));
  }, []);

  return (
    <>
      <input type="hidden" name="ts" value={ts} readOnly />
      <div
        aria-hidden="true"
        style={{ position: 'absolute', left: '-10000px', top: 'auto', width: '1px', height: '1px', overflow: 'hidden' }}
      >
        <label htmlFor="sitio_web">Déjalo en blanco</label>
        <input type="text" id="sitio_web" name="sitio_web" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
    </>
  );
}

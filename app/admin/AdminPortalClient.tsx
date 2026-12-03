'use client';

import React, { useState, useEffect } from 'react';
import { getRecords, loginAdmin, updateRecord, deleteRecord, createContactRecord } from '../actions/contact';
import { getEmailLogs, sendTestEmailToAdmin, type EmailLog } from '../actions/email';
import { getSystemStatus, type DiagItem } from '../actions/diagnostico';
import { listarDocumentosLegalesAdmin, subirDocumentoLegal, eliminarDocumentoLegal, type DocumentoLegal } from '../actions/documentos';
import { SecurePdfViewer } from '../components/LegalDocuments';
import { requestPasswordReset, resetPasswordWithCode, resetPasswordWithToken } from '../actions/password-reset';

const authInputStyle: React.CSSProperties = {
  padding: '0.9rem',
  borderRadius: '10px',
  border: '1px solid rgba(255,255,255,0.15)',
  background: 'rgba(0,0,0,0.4)',
  color: '#fff',
  fontSize: '1rem',
  width: '100%',
  boxSizing: 'border-box',
};

// Campo de contraseña con "ojito" para mostrar/ocultar lo que se escribe
function PasswordField({
  id, label, value, onChange, placeholder = '••••••••', autoComplete, minLength,
}: {
  id: string; label: string; value: string; onChange: (v: string) => void;
  placeholder?: string; autoComplete?: string; minLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', textAlign: 'left' }}>
      <label htmlFor={id} style={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.7)' }}>{label}</label>
      <div style={{ position: 'relative' }}>
        <input
          type={visible ? 'text' : 'password'}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          minLength={minLength}
          required
          style={{ ...authInputStyle, paddingRight: '3rem' }}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          aria-pressed={visible}
          title={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          style={{
            position: 'absolute', right: '0.4rem', top: '50%', transform: 'translateY(-50%)',
            width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: visible ? 'var(--color-cyan)' : 'rgba(255,255,255,0.6)', borderRadius: '8px',
          }}
        >
          {visible ? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
              <line x1="1" y1="1" x2="23" y2="23" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>
      </div>
    </div>
  );
}

export default function AdminPortal() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authToken, setAuthToken] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  // Recuperación de contraseña
  const [authView, setAuthView] = useState<'login' | 'forgot' | 'code' | 'reset'>('login');
  const [infoMsg, setInfoMsg] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  // Diagnóstico del sistema
  const [diag, setDiag] = useState<DiagItem[] | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [testMailMsg, setTestMailMsg] = useState('');
  const [activeTab, setActiveTab] = useState<'dashboard' | 'voluntarios' | 'donaciones' | 'contactos' | 'emails' | 'documentos' | 'diagnostico'>('dashboard');

  // Load session from sessionStorage on mount
  useEffect(() => {
    const savedAuth = sessionStorage.getItem('ua_admin_authenticated');
    const savedToken = sessionStorage.getItem('ua_admin_token');
    if (savedAuth === 'true' && savedToken) {
      setIsAuthenticated(true);
      setAuthToken(savedToken);
    }

    // Si el usuario llegó desde el enlace del correo de recuperación de contraseña
    // (Supabase redirige a /admin#access_token=…&type=recovery)
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (hash.get('type') === 'recovery' && hash.get('access_token')) {
      setResetToken(hash.get('access_token') || '');
      setAuthView('reset');
      window.history.replaceState({}, '', window.location.pathname);
    } else if (hash.get('error')) {
      setErrorMsg('El enlace de recuperación es inválido o venció. Solicita uno nuevo.');
      setAuthView('forgot');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Cuenta regresiva para reenviar el correo de recuperación
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  
  // Real-time Database state
  const [voluntarios, setVoluntarios] = useState<any[]>([]);
  const [donaciones, setDonaciones] = useState<any[]>([]);
  const [contactos, setContactos] = useState<any[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLog[]>([]);
  const [documentosLegales, setDocumentosLegales] = useState<DocumentoLegal[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [docUpdatingId, setDocUpdatingId] = useState<string | null>(null);
  const [viewingDoc, setViewingDoc] = useState<DocumentoLegal | null>(null);
  const [viewingCV, setViewingCV] = useState<{ id: string; nombre: string } | null>(null);

  // Auth Handler (Supabase Auth)
  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    setErrorMsg('');
    try {
      const res = await loginAdmin(email, password);
      if (res.success) {
        setAuthToken(res.token || '');
        setIsAuthenticated(true);
        sessionStorage.setItem('ua_admin_authenticated', 'true');
        sessionStorage.setItem('ua_admin_token', res.token || '');
        setErrorMsg('');
      } else {
        setErrorMsg(res.error || 'Credenciales inválidas.');
      }
    } catch (err) {
      setErrorMsg('Error al conectar con el servidor.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const goTo = (view: 'login' | 'forgot' | 'code' | 'reset') => {
    setAuthView(view);
    setErrorMsg('');
    setInfoMsg('');
    setNewPassword('');
    setConfirmPassword('');
    setResetCode('');
  };

  const sendResetEmail = async () => {
    setIsBusy(true);
    setErrorMsg('');
    const res = await requestPasswordReset(email);
    setIsBusy(false);
    if (res.success) {
      setAuthView('code');
      setInfoMsg('');
      setCooldown(60);
    } else {
      setErrorMsg(res.error || 'No se pudo enviar el correo.');
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendResetEmail();
  };

  const finishReset = () => {
    setAuthView('login');
    setPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setResetCode('');
    setResetToken('');
    setErrorMsg('');
    setInfoMsg('Contraseña actualizada. Ya puedes iniciar sesión con tu nueva contraseña.');
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (newPassword !== confirmPassword) {
      setErrorMsg('Las contraseñas no coinciden.');
      return;
    }
    setIsBusy(true);
    const res = authView === 'reset'
      ? await resetPasswordWithToken(resetToken, newPassword)
      : await resetPasswordWithCode(email, resetCode, newPassword);
    setIsBusy(false);
    if (res.success) finishReset();
    else setErrorMsg(res.error || 'No se pudo cambiar la contraseña.');
  };

  // Logout Handler
  const handleLogout = () => {
    setIsAuthenticated(false);
    setAuthToken('');
    sessionStorage.removeItem('ua_admin_authenticated');
    sessionStorage.removeItem('ua_admin_token');
    window.location.href = '/';
  };

  // Load records from Supabase (passing authorization token to query RLS tables)
  const loadData = async (tokenStr?: string) => {
    setIsLoading(true);
    const activeToken = tokenStr || authToken;
    try {
      const dbVoluntarios = await getRecords('voluntarios', activeToken);
      const dbDonaciones = await getRecords('donaciones', activeToken);
      const dbContactos = await getRecords('contactos', activeToken);
      const logs = await getEmailLogs(activeToken);
      const dbDocumentos = await listarDocumentosLegalesAdmin(activeToken);

      // Only display real database records
      setVoluntarios(dbVoluntarios);
      setDonaciones(dbDonaciones);
      setContactos(dbContactos);
      setEmailLogs(logs);
      setDocumentosLegales(dbDocumentos);
    } catch (e) {
      console.error("Error loading records:", e);
      setVoluntarios([]);
      setDonaciones([]);
      setContactos([]);
      setDocumentosLegales([]);
    } finally {
      setIsLoading(false);
    }
  };

  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const runDiagnostico = async () => {
    setDiagBusy(true);
    setDiag(await getSystemStatus(authToken));
    setDiagBusy(false);
  };

  const sendTestMail = async () => {
    setTestMailMsg('Enviando…');
    const r = await sendTestEmailToAdmin(authToken);
    setTestMailMsg(r.success
      ? `✔ Correo de prueba enviado a tu cuenta (${r.to}) desde ${r.from}. Revisa tu bandeja y el spam.`
      : `✕ No se pudo enviar (desde ${r.from}): ${r.error || 'error desconocido'}`);
    setEmailLogs(await getEmailLogs(authToken));
  };

  const handleUpdateVolunteerStatus = async (id: string, newStatus: 'Aprobado' | 'Contactado' | 'Rechazado' | 'Pendiente') => {
    setUpdatingId(id);
    try {
      const res = await updateRecord('voluntarios', id, { estado: newStatus }, authToken);
      if (res.success) {
        await loadData(authToken);
      } else {
        if (res.error?.includes('column') || res.error?.includes('estado')) {
          alert(`Error al actualizar estado: La base de datos no cuenta con las columnas nuevas de control. Para solucionarlo, ejecuta el script 'supabase/01_esquema.sql' en el editor SQL de Supabase.`);
        } else if (res.error?.includes('AUTH_UNAUTHORIZED') || res.error?.includes('token') || res.error?.includes('401')) {
          alert(`Tu sesión administrativa ha expirado por motivos de seguridad.\n\nPor favor, haz clic en el botón 'Cerrar Sesión' (abajo a la izquierda) e ingresa nuevamente para renovar tu acceso.`);
        } else {
          alert(`Error al actualizar estado: ${res.error}`);
        }
      }
    } catch (e: any) {
      alert(`Error de red: ${e.message}`);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteVolunteer = async (id: string) => {
    if (!confirm('¿Estás seguro de que deseas eliminar permanentemente este registro de voluntario?')) return;
    setUpdatingId(id);
    try {
      const res = await deleteRecord('voluntarios', id, authToken);
      if (res.success) {
        await loadData(authToken);
      } else {
        alert(`Error al eliminar: ${res.error}`);
      }
    } catch (e: any) {
      alert(`Error de red: ${e.message}`);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteDonacion = async (id: string) => {
    if (!confirm('¿Estás seguro de que deseas eliminar permanentemente este registro de donación?')) return;
    setUpdatingId(id);
    try {
      const res = await deleteRecord('donaciones', id, authToken);
      if (res.success) {
        await loadData(authToken);
      } else {
        alert(`Error al eliminar: ${res.error}`);
      }
    } catch (e: any) {
      alert(`Error de red: ${e.message}`);
    } finally {
      setUpdatingId(null);
    }
  };

  useEffect(() => {
    if (isAuthenticated && authToken) {
      loadData(authToken);
    }
  }, [isAuthenticated, authToken]);

  const handleUploadDocumento = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const formData = new FormData(form);
    setIsUploadingDoc(true);
    try {
      const res = await subirDocumentoLegal(formData, authToken);
      if (res.success) {
        form.reset();
        await loadData(authToken);
      } else {
        alert(`Error al subir el documento: ${res.error}`);
      }
    } catch (err: any) {
      alert(`Error de red: ${err.message}`);
    } finally {
      setIsUploadingDoc(false);
    }
  };

  const handleDeleteDocumento = async (doc: DocumentoLegal) => {
    if (!confirm(`¿Eliminar permanentemente "${doc.titulo}"? Esta acción no se puede deshacer.`)) return;
    setDocUpdatingId(doc.id);
    try {
      const res = await eliminarDocumentoLegal(doc.id, doc.storage_key, authToken);
      if (res.success) {
        await loadData(authToken);
      } else {
        alert(`Error al eliminar: ${res.error}`);
      }
    } catch (err: any) {
      alert(`Error de red: ${err.message}`);
    } finally {
      setDocUpdatingId(null);
    }
  };

  const handleToggleActivoDocumento = async (doc: DocumentoLegal) => {
    setDocUpdatingId(doc.id);
    try {
      const res = await updateRecord('documentos_legales', doc.id, { activo: !doc.activo }, authToken);
      if (res.success) {
        await loadData(authToken);
      } else {
        alert(`Error al actualizar: ${res.error}`);
      }
    } catch (err: any) {
      alert(`Error de red: ${err.message}`);
    } finally {
      setDocUpdatingId(null);
    }
  };

  // Calculations for dashboard
  const totalVoluntarios = voluntarios.length;
  const totalDonacionesCount = donaciones.length;
  const totalContactos = contactos.length;
  const totalEmailsSent = emailLogs.length;

  if (!isAuthenticated) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--color-base)',
        backgroundImage: 'radial-gradient(at 50% 50%, rgba(50, 166, 0, 0.15) 0px, transparent 50%)',
        padding: '20px'
      }}>
        <div className="glass-panel" style={{
          position: 'relative',
          padding: '3rem',
          maxWidth: '450px',
          width: '100%',
          textAlign: 'center',
          boxShadow: '0 8px 32px 0 rgba(0, 153, 239, 0.1)',
          border: '1px solid rgba(0, 153, 239, 0.2)'
        }}>
          {/* Close button - redirects to home landing page */}
          <a 
            href="/" 
            style={{
              position: 'absolute',
              top: '1.25rem',
              right: '1.25rem',
              color: 'rgba(255,255,255,0.4)',
              transition: 'all 0.2s',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              background: 'rgba(255,255,255,0.03)',
              border: '1px solid rgba(255,255,255,0.08)',
              textDecoration: 'none'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.color = '#fff';
              e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
              e.currentTarget.style.borderColor = 'rgba(0, 153, 239, 0.3)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.color = 'rgba(255,255,255,0.4)';
              e.currentTarget.style.background = 'rgba(255,255,255,0.03)';
              e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)';
            }}
            title="Volver a la Web"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </a>
          <h2 style={{ fontSize: '1.8rem', color: '#fff', marginBottom: '0.5rem', fontFamily: 'var(--font-heading)' }}>
            {authView === 'login' ? 'Portal Administrativo' : authView === 'reset' ? 'Nueva contraseña' : 'Recuperar contraseña'}
          </h2>
          <p className="overline" style={{ color: 'var(--color-cyan)', fontSize: '0.8rem', letterSpacing: '2px', marginBottom: '2rem' }}>
            CRM La Unión Americana
          </p>

          {authView === 'login' && (
            <form onSubmit={handleAuth} style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', textAlign: 'left' }}>
                <label htmlFor="email" style={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.7)' }}>Correo Electrónico *</label>
                <input
                  type="email"
                  id="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="gerencia@launionamericana.org"
                  autoComplete="username"
                  required
                  style={authInputStyle}
                />
              </div>

              <PasswordField id="password" label="Contraseña *" value={password} onChange={setPassword} autoComplete="current-password" />

              <button
                type="button"
                onClick={() => goTo('forgot')}
                style={{ alignSelf: 'flex-end', marginTop: '-0.5rem', fontSize: '0.85rem', color: 'var(--color-cyan)', textDecoration: 'underline', textUnderlineOffset: '3px' }}
              >
                ¿Olvidaste tu contraseña?
              </button>

              {infoMsg && (
                <p role="status" style={{ color: '#6FE03A', fontSize: '0.85rem', margin: 0, textAlign: 'left' }}>✔ {infoMsg}</p>
              )}
              {errorMsg && (
                <p role="alert" style={{ color: 'var(--color-magenta)', fontSize: '0.85rem', margin: 0, textAlign: 'left' }}>⚠️ {errorMsg}</p>
              )}

              <button disabled={isLoggingIn} type="submit" className="btn btn-primary" style={{ width: '100%', padding: '1rem', marginTop: '0.5rem' }}>
                {isLoggingIn ? 'Iniciando Sesión...' : 'Ingresar al Portal'}
              </button>
            </form>
          )}

          {authView === 'forgot' && (
            <form onSubmit={handleForgot} style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
              <p style={{ margin: 0, textAlign: 'left', fontSize: '0.9rem', color: 'rgba(255,255,255,0.75)' }}>
                Ingresa el correo de tu cuenta y te enviaremos las instrucciones para crear una nueva contraseña.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', textAlign: 'left' }}>
                <label htmlFor="reset-email" style={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.7)' }}>Correo Electrónico *</label>
                <input
                  type="email"
                  id="reset-email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="gerencia@launionamericana.org"
                  autoComplete="username"
                  required
                  style={authInputStyle}
                />
              </div>
              {errorMsg && (
                <p role="alert" style={{ color: 'var(--color-magenta)', fontSize: '0.85rem', margin: 0, textAlign: 'left' }}>⚠️ {errorMsg}</p>
              )}
              <button disabled={isBusy} type="submit" className="btn btn-primary" style={{ width: '100%', padding: '1rem' }}>
                {isBusy ? 'Enviando...' : 'Enviar instrucciones'}
              </button>
              <button type="button" onClick={() => goTo('login')} style={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.7)', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
                ← Volver a iniciar sesión
              </button>
            </form>
          )}

          {(authView === 'code' || authView === 'reset') && (
            <form onSubmit={handleReset} style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
              {authView === 'code' ? (
                <>
                  <p role="status" style={{ margin: 0, textAlign: 'left', fontSize: '0.9rem', color: 'rgba(255,255,255,0.8)' }}>
                    Si <strong>{email}</strong> está registrado, te enviamos un correo. Revisa también la carpeta de spam.
                    Si recibiste un código numérico, escríbelo aquí y elige tu nueva contraseña. Si en lugar de un código recibiste un
                    enlace, ábrelo para definir tu nueva contraseña.
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', textAlign: 'left' }}>
                    <label htmlFor="reset-code" style={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.7)' }}>Código del correo *</label>
                    <input
                      type="text"
                      id="reset-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={10}
                      pattern="[0-9]{6,10}"
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      required
                      style={{ ...authInputStyle, letterSpacing: '0.4em', textAlign: 'center', fontSize: '1.2rem' }}
                    />
                  </div>
                </>
              ) : (
                <p style={{ margin: 0, textAlign: 'left', fontSize: '0.9rem', color: 'rgba(255,255,255,0.75)' }}>
                  Elige tu nueva contraseña.
                </p>
              )}

              <PasswordField id="new-password" label="Nueva contraseña * (mínimo 8 caracteres)" value={newPassword} onChange={setNewPassword} autoComplete="new-password" minLength={8} />
              <PasswordField id="confirm-password" label="Confirmar nueva contraseña *" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" minLength={8} />

              {errorMsg && (
                <p role="alert" style={{ color: 'var(--color-magenta)', fontSize: '0.85rem', margin: 0, textAlign: 'left' }}>⚠️ {errorMsg}</p>
              )}

              <button disabled={isBusy} type="submit" className="btn btn-primary" style={{ width: '100%', padding: '1rem' }}>
                {isBusy ? 'Guardando...' : 'Cambiar contraseña'}
              </button>

              {authView === 'code' && (
                <button
                  type="button"
                  disabled={isBusy || cooldown > 0}
                  onClick={sendResetEmail}
                  style={{ fontSize: '0.85rem', color: cooldown > 0 ? 'rgba(255,255,255,0.4)' : 'var(--color-cyan)', textDecoration: 'underline', textUnderlineOffset: '3px' }}
                >
                  {cooldown > 0 ? `Reenviar correo en ${cooldown}s` : 'Reenviar correo'}
                </button>
              )}
              <button type="button" onClick={() => goTo('login')} style={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.7)', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
                ← Volver a iniciar sesión
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="admin-container">
      {/* Mobile Top Header (visible on mobile only) */}
      <header className="admin-mobile-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <img src="/logo_alta_calidad.png" alt="Logo" style={{ height: '32px', width: 'auto', objectFit: 'contain', borderRadius: '8px', border: '1px solid var(--color-cyan)', backgroundColor: '#fff', padding: '2px' }} />
          <h2 style={{ fontSize: '1rem', color: '#fff', margin: 0, fontFamily: 'var(--font-heading)' }}>UA Admin</h2>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {/* Back to web (active session) */}
          <a 
            href="/"
            style={{
              padding: '0.4rem 0.8rem',
              borderRadius: '8px',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              color: '#fff',
              fontSize: '0.75rem',
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              fontWeight: 600
            }}
            title="Volver a la Landing Page sin cerrar sesión"
          >
            🌐 Web
          </a>
          <button 
            onClick={() => loadData(authToken)}
            disabled={isLoading}
            style={{
              padding: '0.4rem 0.8rem',
              borderRadius: '8px',
              background: 'rgba(0, 153, 239, 0.1)',
              border: '1px solid rgba(0, 153, 239, 0.2)',
              color: 'var(--color-cyan)',
              fontSize: '0.75rem',
              cursor: 'pointer'
            }}
            title="Sincronizar"
          >
            {isLoading ? '...' : '🔄'}
          </button>
          <button 
            onClick={handleLogout}
            style={{
              padding: '0.4rem 0.8rem',
              borderRadius: '8px',
              background: 'rgba(229, 72, 77, 0.1)',
              border: '1px solid rgba(229, 72, 77, 0.2)',
              color: 'var(--color-magenta)',
              fontSize: '0.75rem',
              cursor: 'pointer'
            }}
          >
            Salir
          </button>
        </div>
      </header>

      {/* Sidebar Navigation (becomes Bottom Bar on Mobile) */}
      <aside className="admin-sidebar">
        {/* Logo & Title (Desktop only) */}
        <div className="admin-logo">
          <img 
            src="/logo_alta_calidad.png" 
            alt="La Unión Americana" 
            style={{ 
              height: '45px', 
              width: 'auto',
              objectFit: 'contain',
              borderRadius: '10px',
              border: '1.5px solid var(--color-cyan)',
              boxShadow: '0 0 10px rgba(0, 153, 239, 0.3)',
              backgroundColor: '#fff',
              padding: '4px'
            }} 
          />
          <div>
            <h2>UA Continental</h2>
            <span style={{ fontSize: '0.7rem', color: 'var(--color-cyan)', textTransform: 'uppercase', letterSpacing: '1px' }}>CRM Portal</span>
          </div>
        </div>

        {/* Tab Controls Menu */}
        <div className="admin-menu-list">
          {[
            { id: 'dashboard', label: 'Dashboard', icon: '📊' },
            { id: 'voluntarios', label: 'Voluntarios', icon: '🤝' },
            { id: 'donaciones', label: 'Donaciones', icon: '💰' },
            { id: 'contactos', label: 'Aliados', icon: '✉️' },
            { id: 'documentos', label: 'Documentos Legales', icon: '📄' },
            { id: 'emails', label: 'Correos', icon: '📧' },
            { id: 'diagnostico', label: 'Diagnóstico', icon: '🩺' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`admin-menu-item ${activeTab === tab.id ? 'active' : ''}`}
            >
              <span>{tab.icon}</span>
              {tab.label}
            </button>
          ))}
        </div>

        {/* Desktop Footer Actions */}
        <div className="admin-footer-actions">
          {/* Back to web (active session) */}
          <a 
            href="/"
            style={{
              width: '100%',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.5rem',
              padding: '0.75rem',
              borderRadius: '10px',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              color: 'rgba(255,255,255,0.8)',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              textDecoration: 'none',
              transition: 'all 0.2s'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.1)';
              e.currentTarget.style.color = '#fff';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
              e.currentTarget.style.color = 'rgba(255,255,255,0.8)';
            }}
            title="Volver a la Landing Page sin cerrar sesión"
          >
            🌐 Ver Landing Page
          </a>
          
          <button 
            onClick={() => loadData(authToken)}
            disabled={isLoading}
            style={{
              width: '100%',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.5rem',
              padding: '0.75rem',
              borderRadius: '10px',
              background: 'rgba(0, 153, 239, 0.08)',
              border: '1px solid rgba(0, 153, 239, 0.15)',
              color: 'var(--color-cyan)',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.2s',
              marginTop: '0.5rem'
            }}
          >
            <svg className={isLoading ? 'animate-spin' : ''} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ animation: isLoading ? 'spin 1.5s linear infinite' : 'none' }}>
              <path d="M23 4v6h-6"></path>
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
            </svg>
            Sincronizar
          </button>
          
          <button 
            onClick={handleLogout}
            style={{
              width: '100%',
              padding: '0.75rem',
              borderRadius: '10px',
              background: 'rgba(229, 72, 77, 0.08)',
              border: '1px solid rgba(229, 72, 77, 0.15)',
              color: 'var(--color-magenta)',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.2s',
              marginTop: '0.5rem'
            }}
          >
            Cerrar Sesión
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="admin-content-area">
        {/* Desktop Header bar info (Hidden on mobile) */}
        <div className="hidden-mobile" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', borderBottom: '1px solid rgba(255,255,255,0.06)', paddingBottom: '1.5rem' }}>
          <div>
            <span className="overline" style={{ fontSize: '0.8rem', color: 'var(--color-cyan)' }}>Administración y Control</span>
            <h1 style={{ fontSize: '2rem', margin: '0.25rem 0 0 0', color: '#fff', fontFamily: 'var(--font-heading)' }}>
              {activeTab === 'dashboard' ? 'Dashboard General' :
               activeTab === 'voluntarios' ? 'Registro de Voluntarios' :
               activeTab === 'donaciones' ? 'Gestión de Donaciones' :
               activeTab === 'contactos' ? 'Aliados y Mensajes' :
               activeTab === 'documentos' ? 'Documentos Legales y Normativos' :
               activeTab === 'diagnostico' ? 'Diagnóstico del Sistema' : 'Historial de Correos'}
            </h1>
          </div>
        </div>

        {/* TAB CONTENTS */}
        
        {/* TAB 1: DASHBOARD */}
        {activeTab === 'dashboard' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2.5rem' }}>
            
            {/* KPI Cards Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.5rem' }}>
              <div className="glass-panel" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', borderLeft: '4px solid var(--color-cyan)' }}>
                <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '1px' }}>Voluntarios Registrados</span>
                <strong style={{ fontSize: '2.5rem', color: '#fff', margin: '0.5rem 0', fontFamily: 'var(--font-heading)' }}>{totalVoluntarios}</strong>
                <span style={{ fontSize: '0.8rem', color: '#0099EF' }}>🤝 Talento Continental</span>
              </div>
              <div className="glass-panel" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', borderLeft: '4px solid var(--color-violet)' }}>
                <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '1px' }}>Financiadores e Inversores</span>
                <strong style={{ fontSize: '2.5rem', color: '#fff', margin: '0.5rem 0', fontFamily: 'var(--font-heading)' }}>{totalDonacionesCount}</strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--color-violet)' }}>💰 Empresas & Donaciones</span>
              </div>
              <div className="glass-panel" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', borderLeft: '4px solid var(--color-magenta)' }}>
                <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '1px' }}>Mensajes y Alianzas</span>
                <strong style={{ fontSize: '2.5rem', color: '#fff', margin: '0.5rem 0', fontFamily: 'var(--font-heading)' }}>{totalContactos}</strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--color-magenta)' }}>✉️ Solicitudes del Hub</span>
              </div>
              <div className="glass-panel" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', borderLeft: '4px solid #4caf50' }}>
                <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: '1px' }}>Notificaciones Enviadas</span>
                <strong style={{ fontSize: '2.5rem', color: '#fff', margin: '0.5rem 0', fontFamily: 'var(--font-heading)' }}>{totalEmailsSent}</strong>
                <span style={{ fontSize: '0.8rem', color: '#4caf50' }}>📧 Correos Automáticos</span>
              </div>
            </div>

            {/* Graphs & Actions Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '2rem' }}>
              
              {/* CSS Graph Card */}
              <div className="glass-panel" style={{ padding: '2.5rem' }}>
                <h3 style={{ fontSize: '1.25rem', color: '#fff', marginBottom: '1.5rem', fontFamily: 'var(--font-heading)' }}>
                  Interacciones por Nodo (País)
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
                  {[
                    { pais: 'Colombia', valor: 100, color: 'var(--color-cyan)' }
                  ].map((bar, i) => (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                        <span style={{ color: '#fff', fontWeight: 600 }}>{bar.pais}</span>
                        <span style={{ color: 'rgba(255,255,255,0.5)' }}>{bar.valor}% del volumen</span>
                      </div>
                      <div style={{ width: '100%', height: '8px', background: 'rgba(255,255,255,0.05)', borderRadius: '4px', overflow: 'hidden' }}>
                        <div style={{ width: `${bar.valor}%`, height: '100%', background: bar.color, borderRadius: '4px' }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Feed Card */}
              <div className="glass-panel" style={{ padding: '2.5rem', maxHeight: '420px', overflowY: 'auto' }}>
                <h3 style={{ fontSize: '1.25rem', color: '#fff', marginBottom: '1.5rem', fontFamily: 'var(--font-heading)' }}>
                  Actividad Reciente (Tiempo Real)
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
                  {voluntarios.slice(0, 2).map((item, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: '1rem', borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '1rem' }}>
                      <div style={{ fontSize: '1.5rem' }}>🤝</div>
                      <div>
                        <p style={{ margin: 0, fontWeight: 700, color: '#fff', fontSize: '0.95rem' }}>{item.nombre} se postuló como Voluntario</p>
                        <p style={{ margin: '0.2rem 0 0 0', color: 'rgba(255,255,255,0.5)', fontSize: '0.85rem' }}>País: {item.pais} | Hace unas horas</p>
                      </div>
                    </div>
                  ))}
                  {donaciones.slice(0, 2).map((item, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: '1rem', borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '1rem' }}>
                      <div style={{ fontSize: '1.5rem' }}>💰</div>
                      <div>
                        <p style={{ margin: 0, fontWeight: 700, color: '#fff', fontSize: '0.95rem' }}>Donación de {item.nombre}</p>
                        <p style={{ margin: '0.2rem 0 0 0', color: 'rgba(255,255,255,0.5)', fontSize: '0.85rem' }}>Monto: {item.monto || 'Bienes'} | Hace unas horas</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

            </div>

          </div>
        )}

        {/* TAB 2: VOLUNTARIOS LIST */}
        {activeTab === 'voluntarios' && (
          <div className="glass-panel" style={{ padding: '2rem', overflowX: 'auto' }}>
            <h3 style={{ fontSize: '1.25rem', color: '#fff', marginBottom: '1.5rem', fontFamily: 'var(--font-heading)' }}>
              Registro de Voluntariado Continental
            </h3>
            {voluntarios.length === 0 ? (
              <p style={{ color: 'rgba(255,255,255,0.5)', textAlign: 'center', padding: '2rem' }}>No hay solicitudes de voluntariado actualmente.</p>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '600px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.6)', fontSize: '0.85rem' }}>
                    <th style={{ padding: '1rem' }}>Nombre</th>
                    <th style={{ padding: '1rem' }}>Contacto</th>
                    <th style={{ padding: '1rem' }}>País</th>
                    <th style={{ padding: '1rem' }}>Mensaje/Habilidades</th>
                    <th style={{ padding: '1rem' }}>Hoja de Vida</th>
                    <th style={{ padding: '1rem' }}>Estado</th>
                    <th style={{ padding: '1rem', textAlign: 'center' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {voluntarios.map((item, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', fontSize: '0.95rem' }}>
                      <td style={{ padding: '1.2rem 1rem', fontWeight: 600, color: '#fff' }}>{item.nombre}</td>
                      <td style={{ padding: '1.2rem 1rem' }}>
                        <a href={`mailto:${item.email}`} style={{ color: 'var(--color-cyan)', textDecoration: 'none' }}>{item.email}</a>
                      </td>
                      <td style={{ padding: '1.2rem 1rem' }}>{item.pais || 'No especificado'}</td>
                      <td style={{ padding: '1.2rem 1rem', color: '#aaa', maxWidth: '280px', whiteSpace: 'normal', wordBreak: 'break-word' }}>{item.mensaje || 'Sin detalles'}</td>
                      <td style={{ padding: '1.2rem 1rem' }}>
                        {item.hoja_vida_key ? (
                          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                            {/\.pdf$/i.test(item.hoja_vida_nombre || item.hoja_vida_key) && (
                              <button
                                onClick={() => setViewingCV({ id: item.id, nombre: item.hoja_vida_nombre || 'Hoja de Vida.pdf' })}
                                style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(50, 166, 0, 0.15)', border: '1px solid var(--color-violet)', color: 'var(--color-violet)', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}
                                title="Ver dentro del portal"
                              >
                                👁️ Ver
                              </button>
                            )}
                            <a
                              href={`/api/voluntarios-cv/${item.id}?token=${encodeURIComponent(authToken)}`}
                              style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(0, 153, 239, 0.1)', border: '1px solid rgba(0, 153, 239, 0.3)', color: 'var(--color-cyan)', fontSize: '0.8rem', fontWeight: 600, textDecoration: 'none', whiteSpace: 'nowrap' }}
                              title={item.hoja_vida_nombre || 'Descargar hoja de vida'}
                            >
                              📄 Descargar
                            </a>
                          </div>
                        ) : (
                          <span style={{ color: 'rgba(255,255,255,0.3)', fontSize: '0.85rem' }}>—</span>
                        )}
                      </td>
                      <td style={{ padding: '1.2rem 1rem' }}>
                        <span style={{
                          padding: '0.25rem 0.75rem',
                          borderRadius: '8px',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          background: item.estado === 'Aprobado' ? 'rgba(76, 175, 80, 0.2)' : item.estado === 'Contactado' ? 'rgba(50, 166, 0, 0.2)' : item.estado === 'Rechazado' ? 'rgba(229, 72, 77, 0.2)' : 'rgba(0, 153, 239, 0.15)',
                          color: item.estado === 'Aprobado' ? '#4caf50' : item.estado === 'Contactado' ? 'var(--color-violet)' : item.estado === 'Rechazado' ? 'var(--color-magenta)' : 'var(--color-cyan)',
                          border: `1px solid ${item.estado === 'Aprobado' ? '#4caf50' : item.estado === 'Contactado' ? 'var(--color-violet)' : item.estado === 'Rechazado' ? 'var(--color-magenta)' : 'var(--color-cyan)'}`
                        }}>
                          {item.estado === 'Aprobado' ? '✔️ ' : item.estado === 'Contactado' ? '📞 ' : item.estado === 'Rechazado' ? '✕ ' : '🕓 '}
                          {item.estado === 'Contactado' ? 'En revisión' : (item.estado || 'Nuevo')}
                        </span>
                      </td>
                      <td style={{ padding: '1.2rem 1rem', textAlign: 'center' }}>
                        {updatingId === item.id ? (
                          <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.4)' }}>Procesando...</span>
                        ) : (
                          <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                            {(!item.estado || item.estado === 'Nuevo' || item.estado === 'Pendiente') && (
                              <>
                                <button 
                                  onClick={() => handleUpdateVolunteerStatus(item.id, 'Aprobado')}
                                  style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(76, 175, 80, 0.15)', border: '1px solid rgba(76, 175, 80, 0.3)', color: '#4caf50', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                                  title="Aprobar Voluntario"
                                >
                                  ✔️ Aprobar
                                </button>
                                <button 
                                  onClick={() => handleUpdateVolunteerStatus(item.id, 'Contactado')}
                                  style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(50, 166, 0, 0.15)', border: '1px solid rgba(50, 166, 0, 0.3)', color: 'var(--color-violet)', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                                  title="Marcar En revisión (envía un correo al voluntario)"
                                >
                                  🔎 En revisión
                                </button>
                                <button 
                                  onClick={() => handleUpdateVolunteerStatus(item.id, 'Rechazado')}
                                  style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(229, 72, 77, 0.1)', border: '1px solid rgba(229, 72, 77, 0.2)', color: 'var(--color-magenta)', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                                  title="Rechazar Voluntario"
                                >
                                  ❌ Rechazar
                                </button>
                              </>
                            )}
                            {(item.estado === 'Aprobado' || item.estado === 'Contactado') && (
                              <button 
                                onClick={() => handleUpdateVolunteerStatus(item.id, 'Rechazado')}
                                style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(229, 72, 77, 0.1)', border: '1px solid rgba(229, 72, 77, 0.2)', color: 'var(--color-magenta)', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                                title="Rechazar Voluntario"
                              >
                                ❌ Rechazar
                              </button>
                            )}
                            {item.estado === 'Rechazado' && (
                              <>
                                <button 
                                  onClick={() => handleUpdateVolunteerStatus(item.id, 'Pendiente')}
                                  style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(0, 153, 239, 0.1)', border: '1px solid rgba(0, 153, 239, 0.2)', color: 'var(--color-cyan)', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                                  title="Reactivar a Pendiente"
                                >
                                  🔄 Reactivar
                                </button>
                                <button 
                                  onClick={() => handleDeleteVolunteer(item.id)}
                                  style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(229, 72, 77, 0.2)', border: '1px solid #E5484D', color: '#fff', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                                  title="Eliminar de la Base de Datos"
                                >
                                  🗑️ Eliminar
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB 3: DONACIONES LIST */}
        {activeTab === 'donaciones' && (
          <div className="glass-panel" style={{ padding: '2rem', overflowX: 'auto' }}>
            <h3 style={{ fontSize: '1.25rem', color: '#fff', marginBottom: '1.5rem', fontFamily: 'var(--font-heading)' }}>
              Registro de Donantes y Aliados Financieros
            </h3>
            {donaciones.length === 0 ? (
              <p style={{ color: 'rgba(255,255,255,0.5)', textAlign: 'center', padding: '2rem' }}>No hay solicitudes de donación registradas.</p>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '600px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.6)', fontSize: '0.85rem' }}>
                    <th style={{ padding: '1rem' }}>Donante / Entidad</th>
                    <th style={{ padding: '1rem' }}>Email</th>
                    <th style={{ padding: '1rem' }}>País</th>
                    <th style={{ padding: '1rem' }}>Detalles de la Contribución</th>
                    <th style={{ padding: '1rem' }}>Monto Est. / Recurso</th>
                    <th style={{ padding: '1rem', textAlign: 'center' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {donaciones.map((item, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', fontSize: '0.95rem' }}>
                      <td style={{ padding: '1.2rem 1rem', fontWeight: 600, color: '#fff' }}>{item.nombre}</td>
                      <td style={{ padding: '1.2rem 1rem' }}>
                        <a href={`mailto:${item.email}`} style={{ color: 'var(--color-cyan)', textDecoration: 'none' }}>{item.email}</a>
                      </td>
                      <td style={{ padding: '1.2rem 1rem' }}>{item.pais || 'No especificado'}</td>
                      <td style={{ padding: '1.2rem 1rem', color: '#aaa', maxWidth: '300px', whiteSpace: 'normal', wordBreak: 'break-word' }}>{item.mensaje || 'Sin detalles'}</td>
                      <td style={{ padding: '1.2rem 1rem', fontWeight: 700, color: 'var(--color-cyan)' }}>{item.monto || 'Tangible (Insumos)'}</td>
                      <td style={{ padding: '1.2rem 1rem', textAlign: 'center' }}>
                        {updatingId === item.id ? (
                          <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.4)' }}>Procesando...</span>
                        ) : (
                          <button
                            onClick={() => handleDeleteDonacion(item.id)}
                            style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(229, 72, 77, 0.2)', border: '1px solid #E5484D', color: '#fff', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                            title="Eliminar de la Base de Datos"
                          >
                            🗑️ Eliminar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB 4: CONTACTOS LIST */}
        {activeTab === 'contactos' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
            {/* Create Ally Form Panel */}
            <div className="glass-panel" style={{ padding: '2rem' }}>
              <h3 style={{ fontSize: '1.25rem', color: '#fff', marginBottom: '1.2rem', fontFamily: 'var(--font-heading)' }}>
                🤝 Registrar Nuevo Aliado Continental
              </h3>
              <form 
                onSubmit={async (e) => {
                  e.preventDefault();
                  const target = e.target as HTMLFormElement;
                  const nombre = (target.elements.namedItem('ally_nombre') as HTMLInputElement).value;
                  const email = (target.elements.namedItem('ally_email') as HTMLInputElement).value;
                  const pais = (target.elements.namedItem('ally_pais') as HTMLInputElement).value;
                  const mensaje = (target.elements.namedItem('ally_mensaje') as HTMLTextAreaElement).value;

                  setIsLoading(true);
                  try {
                    const res = await createContactRecord({
                      nombre,
                      email,
                      tipo: 'Organización Aliada',
                      pais,
                      mensaje
                    }, authToken);

                    if (res.success) {
                      target.reset();
                      await loadData(authToken);
                    } else {
                      alert(`Error al registrar aliado: ${res.error}`);
                    }
                  } catch (err: any) {
                    alert(`Error de red: ${err.message}`);
                  } finally {
                    setIsLoading(false);
                  }
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '1.2rem'
                }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.7)' }}>Nombre del Aliado *</label>
                    <input required name="ally_nombre" type="text" placeholder="Ej. Fundación Solar" style={{ padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(0,0,0,0.3)', color: '#fff' }} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.7)' }}>Correo Electrónico *</label>
                    <input required name="ally_email" type="email" placeholder="contacto@empresa.com" style={{ padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(0,0,0,0.3)', color: '#fff' }} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.7)' }}>País de Origen</label>
                    <input name="ally_pais" type="text" placeholder="Ej. México" style={{ padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(0,0,0,0.3)', color: '#fff' }} />
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  <label style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.7)' }}>Detalles de Alianza / Mensaje</label>
                  <textarea name="ally_mensaje" rows={2} placeholder="Descripción del convenio, interés o tipo de alianza..." style={{ padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(0,0,0,0.3)', color: '#fff', resize: 'vertical' }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button 
                    disabled={isLoading}
                    type="submit" 
                    className="btn btn-primary"
                    style={{ padding: '0.75rem 1.5rem', borderRadius: '8px', fontSize: '0.9rem', cursor: 'pointer' }}
                  >
                    {isLoading ? 'Registrando...' : '➕ Registrar Aliado'}
                  </button>
                </div>
              </form>
            </div>

            {/* Allies list table */}
            <div className="glass-panel" style={{ padding: '2rem', overflowX: 'auto' }}>
              <h3 style={{ fontSize: '1.25rem', color: '#fff', marginBottom: '1.5rem', fontFamily: 'var(--font-heading)' }}>
                Bandeja de Entrada — Mensajes y Alianzas Registradas
              </h3>
              {contactos.length === 0 ? (
                <p style={{ color: 'rgba(255,255,255,0.5)', textAlign: 'center', padding: '2rem' }}>Bandeja de entrada vacía.</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '600px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.6)', fontSize: '0.85rem' }}>
                      <th style={{ padding: '1rem' }}>Nombre</th>
                      <th style={{ padding: '1rem' }}>Email</th>
                      <th style={{ padding: '1rem' }}>País</th>
                      <th style={{ padding: '1rem' }}>Mensaje / Detalles</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contactos.map((item, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', fontSize: '0.95rem' }}>
                        <td style={{ padding: '1.2rem 1rem', fontWeight: 600, color: '#fff' }}>{item.nombre}</td>
                        <td style={{ padding: '1.2rem 1rem' }}>
                          <a href={`mailto:${item.email}`} style={{ color: 'var(--color-cyan)', textDecoration: 'none' }}>{item.email}</a>
                        </td>
                        <td style={{ padding: '1.2rem 1rem' }}>{item.pais || 'No especificado'}</td>
                        <td style={{ padding: '1.2rem 1rem', color: '#aaa', maxWidth: '400px', whiteSpace: 'normal', wordBreak: 'break-word' }}>{item.mensaje || 'Sin mensaje'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB: DOCUMENTOS LEGALES */}
        {activeTab === 'documentos' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
            {/* Upload Form Panel */}
            <div className="glass-panel" style={{ padding: '2rem' }}>
              <h3 style={{ fontSize: '1.25rem', color: '#fff', marginBottom: '1.2rem', fontFamily: 'var(--font-heading)' }}>
                📄 Subir Nuevo Documento Legal
              </h3>
              <form onSubmit={handleUploadDocumento} style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.7)' }}>Título *</label>
                    <input required name="titulo" type="text" placeholder="Ej. Acta de Constitución" style={{ padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(0,0,0,0.3)', color: '#fff' }} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.7)' }}>Categoría</label>
                    <input name="categoria" type="text" placeholder="Ej. Estatutos" style={{ padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(0,0,0,0.3)', color: '#fff' }} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.7)' }}>Orden</label>
                    <input name="orden" type="number" defaultValue={0} style={{ padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(0,0,0,0.3)', color: '#fff' }} />
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  <label style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.7)' }}>Descripción</label>
                  <textarea name="descripcion" rows={2} placeholder="Breve descripción del documento..." style={{ padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(0,0,0,0.3)', color: '#fff', resize: 'vertical' }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                  <label style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.7)' }}>Archivo PDF *</label>
                  <input required name="file" type="file" accept="application/pdf,.pdf" style={{ padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(0,0,0,0.3)', color: '#fff' }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    disabled={isUploadingDoc}
                    type="submit"
                    className="btn btn-primary"
                    style={{ padding: '0.75rem 1.5rem', borderRadius: '8px', fontSize: '0.9rem', cursor: 'pointer' }}
                  >
                    {isUploadingDoc ? 'Subiendo...' : '⬆️ Subir Documento'}
                  </button>
                </div>
              </form>
            </div>

            {/* Documents Table */}
            <div className="glass-panel" style={{ padding: '2rem', overflowX: 'auto' }}>
              <h3 style={{ fontSize: '1.25rem', color: '#fff', marginBottom: '1.5rem', fontFamily: 'var(--font-heading)' }}>
                Documentos Publicados
              </h3>
              {documentosLegales.length === 0 ? (
                <p style={{ color: 'rgba(255,255,255,0.5)', textAlign: 'center', padding: '2rem' }}>Aún no se ha subido ningún documento.</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '600px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.6)', fontSize: '0.85rem' }}>
                      <th style={{ padding: '1rem' }}>Título</th>
                      <th style={{ padding: '1rem' }}>Categoría</th>
                      <th style={{ padding: '1rem' }}>Orden</th>
                      <th style={{ padding: '1rem' }}>Estado</th>
                      <th style={{ padding: '1rem', textAlign: 'center' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {documentosLegales.map((doc) => (
                      <tr key={doc.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', fontSize: '0.95rem' }}>
                        <td style={{ padding: '1.2rem 1rem', fontWeight: 600, color: '#fff' }}>{doc.titulo}</td>
                        <td style={{ padding: '1.2rem 1rem', color: '#aaa' }}>{doc.categoria || '—'}</td>
                        <td style={{ padding: '1.2rem 1rem', color: '#aaa' }}>{doc.orden}</td>
                        <td style={{ padding: '1.2rem 1rem' }}>
                          <span style={{
                            padding: '0.25rem 0.75rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 700,
                            background: doc.activo ? 'rgba(76, 175, 80, 0.2)' : 'rgba(229, 72, 77, 0.2)',
                            color: doc.activo ? '#4caf50' : 'var(--color-magenta)',
                            border: `1px solid ${doc.activo ? '#4caf50' : 'var(--color-magenta)'}`
                          }}>
                            {doc.activo ? '✅ Publicado' : '🙈 Oculto'}
                          </span>
                        </td>
                        <td style={{ padding: '1.2rem 1rem', textAlign: 'center' }}>
                          {docUpdatingId === doc.id ? (
                            <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.4)' }}>Procesando...</span>
                          ) : (
                            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                              <button
                                onClick={() => setViewingDoc(doc)}
                                style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(0, 153, 239, 0.1)', border: '1px solid rgba(0, 153, 239, 0.2)', color: 'var(--color-cyan)', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                                title="Ver documento"
                              >
                                👁️ Ver
                              </button>
                              <button
                                onClick={() => handleToggleActivoDocumento(doc)}
                                style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(50, 166, 0, 0.15)', border: '1px solid rgba(50, 166, 0, 0.3)', color: 'var(--color-violet)', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                                title={doc.activo ? 'Ocultar del sitio público' : 'Publicar en el sitio público'}
                              >
                                {doc.activo ? '🙈 Ocultar' : '✅ Publicar'}
                              </button>
                              <button
                                onClick={() => handleDeleteDocumento(doc)}
                                style={{ padding: '0.35rem 0.75rem', borderRadius: '6px', background: 'rgba(229, 72, 77, 0.2)', border: '1px solid #E5484D', color: '#fff', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                                title="Eliminar permanentemente"
                              >
                                🗑️ Eliminar
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: EMAILS INFORMATION */}
        {activeTab === 'diagnostico' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div className="glass-panel" style={{ padding: '2rem' }}>
              <h2 style={{ fontSize: '1.5rem', color: '#fff', margin: '0 0 0.5rem 0' }}>Diagnóstico del sistema</h2>
              <p style={{ color: 'rgba(255,255,255,0.7)', margin: '0 0 1.25rem 0' }}>
                Comprueba la conexión con Supabase (tablas, registro de solicitudes, archivos) y con Resend (correos).
                Las pruebas de escritura usan un registro temporal que se borra de inmediato.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                <button onClick={runDiagnostico} disabled={diagBusy} className="btn btn-primary" style={{ padding: '0.8rem 1.6rem' }}>
                  {diagBusy ? 'Comprobando…' : 'Ejecutar diagnóstico'}
                </button>
                <button onClick={sendTestMail} className="btn btn-secondary" style={{ padding: '0.8rem 1.6rem' }}>
                  Enviar correo de prueba a mi cuenta
                </button>
              </div>
              {testMailMsg && <p role="status" style={{ marginTop: '1rem', color: testMailMsg.startsWith('✔') ? '#6FE03A' : testMailMsg.startsWith('✕') ? 'var(--color-magenta)' : '#fff' }}>{testMailMsg}</p>}
            </div>

            {diag && (
              <div className="glass-panel" style={{ padding: '1.5rem' }}>
                {diag.map((d, i) => (
                  <div key={i} style={{ display: 'flex', gap: '0.9rem', padding: '0.8rem 0', borderTop: i ? '1px solid rgba(255,255,255,0.08)' : 'none' }}>
                    <span aria-hidden="true">{d.estado === 'ok' ? '✅' : d.estado === 'aviso' ? '⚠️' : '❌'}</span>
                    <div>
                      <div style={{ color: '#fff', fontWeight: 600 }}>{d.nombre}</div>
                      <div style={{ color: d.estado === 'error' ? 'var(--color-magenta)' : 'rgba(255,255,255,0.7)', fontSize: '0.9rem' }}>{d.detalle}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="glass-panel" style={{ padding: '1.5rem' }}>
              <h3 style={{ fontSize: '1.15rem', color: '#fff', margin: '0 0 0.25rem 0' }}>Últimos correos del servidor</h3>
              <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: '0.8rem', margin: '0 0 1rem 0' }}>Se guardan en memoria: se borran cuando el servidor se reinicia.</p>
              {emailLogs.length === 0 && <p style={{ color: 'rgba(255,255,255,0.6)' }}>Aún no hay correos desde el último reinicio.</p>}
              {emailLogs.slice(0, 15).map((l) => (
                <div key={l.id} style={{ padding: '0.6rem 0', borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: '0.88rem' }}>
                  <span style={{ color: l.status === 'enviado' ? '#6FE03A' : 'var(--color-magenta)', fontWeight: 700 }}>
                    {l.status === 'enviado' ? '✔ Enviado' : l.status === 'sin_configurar' ? '✕ Sin configurar' : l.status === 'fallido' ? '✕ Falló' : 'Registrado'}
                  </span>
                  <span style={{ color: '#fff' }}> · {l.to}</span>
                  <span style={{ color: 'rgba(255,255,255,0.5)' }}> · {l.type} · {new Date(l.date).toLocaleString('es-CO')}</span>
                  {l.error && <div style={{ color: 'var(--color-magenta)', fontSize: '0.8rem' }}>{l.error}</div>}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'emails' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
            <div className="glass-panel" style={{ padding: '3rem', textAlign: 'center' }}>
              <div style={{ 
                width: '80px', 
                height: '80px', 
                borderRadius: '50%', 
                background: 'rgba(0, 153, 239, 0.1)', 
                border: '1.5px solid var(--color-cyan)', 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center', 
                margin: '0 auto 1.5rem auto',
                boxShadow: '0 0 20px rgba(0, 153, 239, 0.3)'
              }}>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--color-cyan)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                  <polyline points="22,6 12,13 2,6"></polyline>
                </svg>
              </div>

              <h2 style={{ fontSize: '1.8rem', color: '#fff', marginBottom: '0.5rem', fontFamily: 'var(--font-heading)' }}>
                Correo Corporativo Oficial
              </h2>
              <p className="overline" style={{ color: 'var(--color-cyan)', fontSize: '0.85rem', letterSpacing: '2px', marginBottom: '2rem' }}>
                La Unión Americana ONG
              </p>

              <div style={{ 
                background: 'rgba(0,0,0,0.3)', 
                border: '1px solid rgba(255,255,255,0.05)', 
                padding: '2rem', 
                borderRadius: '16px', 
                maxWidth: '500px', 
                margin: '0 auto',
                boxShadow: '0 4px 15px rgba(0,0,0,0.2)'
              }}>
                <span style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '1px' }}>Dirección de Email Directo</span>
                <h3 style={{ fontSize: '1.6rem', color: '#fff', margin: '0.5rem 0 1.5rem 0', fontFamily: 'monospace', fontWeight: 'bold' }}>
                  gerencia@launionamericana.org
                </h3>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem', textAlign: 'left', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '1.5rem' }}>
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)' }}>Propósito:</span>
                    <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.9rem', color: '#fff', fontWeight: 600 }}>Atención y Alianzas</p>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)' }}>Estado del Canal:</span>
                    <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.9rem', color: '#4caf50', fontWeight: 600 }}>🟢 Operacional</p>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)' }}>Servidor:</span>
                    <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.9rem', color: '#fff', fontWeight: 600 }}>Resend (correo transaccional)</p>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)' }}>Seguridad:</span>
                    <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.9rem', color: 'var(--color-cyan)', fontWeight: 600 }}>SSL/TLS Encrypted</p>
                  </div>
                </div>
              </div>

              <div style={{ marginTop: '2.5rem', fontSize: '0.9rem', color: 'rgba(255,255,255,0.5)', maxWidth: '600px', margin: '2.5rem auto 0 auto', lineHeight: '1.6' }}>
                <p>
                  Este canal de comunicación está enlazado directamente a los sistemas de correspondencia de la ONG. Cualquier solicitud, registro de voluntariado o aportación monetaria se procesa en tiempo real y notifica a esta dirección de manera inmediata.
                </p>
              </div>
            </div>
          </div>
        )}

      </div>

      {viewingDoc && (
        <SecurePdfViewer documento={viewingDoc} onClose={() => setViewingDoc(null)} />
      )}

      {viewingCV && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 2100,
            background: 'rgba(0,0,0,0.92)',
            display: 'flex', flexDirection: 'column',
          }}
        >
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '1rem 1.5rem', borderBottom: '1px solid rgba(255,255,255,0.1)',
            background: 'rgba(10,10,15,0.9)',
          }}>
            <span style={{ color: '#fff', fontWeight: 600, fontFamily: 'var(--font-heading)' }}>
              {viewingCV.nombre}
            </span>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <a
                href={`/api/voluntarios-cv/${viewingCV.id}?token=${encodeURIComponent(authToken)}`}
                style={{ background: 'rgba(0, 153, 239, 0.1)', border: '1px solid rgba(0, 153, 239, 0.3)', borderRadius: '8px', padding: '0.5rem 1rem', color: 'var(--color-cyan)', cursor: 'pointer', fontSize: '0.85rem', textDecoration: 'none', fontWeight: 600 }}
              >
                📄 Descargar
              </a>
              <button
                onClick={() => setViewingCV(null)}
                aria-label="Cerrar"
                style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', padding: '0.5rem 1rem', color: '#fff', cursor: 'pointer', fontSize: '0.85rem' }}
              >
                ✕ Cerrar
              </button>
            </div>
          </div>
          <iframe
            src={`/api/voluntarios-cv/${viewingCV.id}?token=${encodeURIComponent(authToken)}&disposition=inline`}
            title={viewingCV.nombre}
            style={{ flex: 1, width: '100%', border: 'none', background: '#fff' }}
          />
        </div>
      )}
    </div>
  );
}

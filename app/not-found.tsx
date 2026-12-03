import Link from 'next/link';

export const metadata = { title: 'Página no encontrada — La Unión Americana' };

export default function NotFound() {
  return (
    <section
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '140px 24px 80px',
        textAlign: 'center',
      }}
    >
      <div style={{ maxWidth: '640px' }}>
        <p
          style={{
            margin: '0 0 1rem',
            fontSize: '0.8rem',
            fontWeight: 600,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            color: '#9FD8FF',
            maxWidth: 'none',
          }}
        >
          Error 404
        </p>
        <h1
          style={{
            margin: '0 0 1rem',
            fontSize: 'clamp(2.4rem, 7vw, 4.5rem)',
            lineHeight: 1,
            background: 'linear-gradient(90deg, #0099EF, #4CCB1E)',
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            color: 'transparent',
          }}
        >
          Esta página no existe
        </h1>
        <p style={{ margin: '0 auto 2rem', color: 'rgba(255,255,255,0.78)', fontSize: '1.1rem' }}>
          El enlace puede haber cambiado o el contenido ya no está disponible. Puedes volver al inicio o ayudarnos a
          seguir cambiando vidas.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'center' }}>
          <Link href="/" className="btn btn-primary">Volver al inicio</Link>
          <Link href="/donaciones" className="btn btn-secondary">Apoyar la causa</Link>
          <Link href="/unete" className="btn btn-secondary">Ser voluntario</Link>
        </div>
      </div>
    </section>
  );
}

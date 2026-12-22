import Link from 'next/link';

export default function HomePage() {
  return (
    <main
      className="screen screen-sky"
      style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 16 }}
    >
      <div className="stack" style={{ marginBottom: 'auto', marginTop: 48 }}>
        <span className="caption" style={{ color: 'var(--navy-700)' }}>
          FlightMates
        </span>
        <h1 className="display">See who&apos;s on your flight</h1>
        <p className="body" style={{ maxWidth: 320, color: 'var(--navy-700)' }}>
          Meet other students flying between South Asia and Europe before you take off.
        </p>
      </div>
      <Link href="/signup" className="btn btn-primary">
        Create account
      </Link>
      <Link href="/login" className="btn btn-tertiary" style={{ background: 'var(--white)' }}>
        I already have an account
      </Link>
    </main>
  );
}

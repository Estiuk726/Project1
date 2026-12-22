'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type SyntheticEvent } from 'react';
import { ErrorText } from '../../components/ui';
import { api, formText } from '../../lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = formText(form, 'email');
    setBusy(true);
    setError(null);
    const result = await api('/auth/login', {
      body: { email, password: formText(form, 'password') },
    });
    setBusy(false);
    if (!result.ok) {
      if (result.code === 'EMAIL_NOT_VERIFIED') {
        sessionStorage.setItem('fm_signup_email', email);
        router.push('/verify');
        return;
      }
      setError(result.message);
      return;
    }
    router.replace('/trips');
  }

  return (
    <main className="screen">
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <h1 className="h1">Welcome back</h1>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required autoComplete="email" />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
          />
        </div>
        <ErrorText message={error} />
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Logging in…' : 'Log in'}
        </button>
        <p className="caption" style={{ textAlign: 'center' }}>
          New here? <Link href="/signup">Create an account</Link>
        </p>
      </form>
    </main>
  );
}

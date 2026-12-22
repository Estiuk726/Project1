'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type SyntheticEvent } from 'react';
import { ErrorText } from '../../components/ui';
import { api, formText } from '../../lib/api';

/** PRD 7.1 screen 1: first name, email, date of birth, password. */
export default function SignupPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = formText(form, 'email');
    setBusy(true);
    setError(null);
    const result = await api('/auth/signup', {
      body: {
        firstName: formText(form, 'firstName'),
        email,
        password: formText(form, 'password'),
        dateOfBirth: formText(form, 'dateOfBirth'),
      },
    });
    setBusy(false);
    if (!result.ok) {
      setError(
        result.code === 'INVALID_INPUT'
          ? 'Check the highlighted fields and try again.'
          : result.message,
      );
      return;
    }
    sessionStorage.setItem('fm_signup_email', email);
    router.push('/verify');
  }

  return (
    <main className="screen">
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <h1 className="h1">Create your account</h1>
        <p className="body muted">
          You need to be 18 or older. Your email and birthday stay private.
        </p>
        <div className="field">
          <label htmlFor="firstName">First name</label>
          <input
            id="firstName"
            name="firstName"
            required
            maxLength={50}
            autoComplete="given-name"
          />
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required autoComplete="email" />
        </div>
        <div className="field">
          <label htmlFor="dateOfBirth">Date of birth</label>
          <input id="dateOfBirth" name="dateOfBirth" type="date" required />
        </div>
        <div className="field">
          <label htmlFor="password">Password (8 or more characters)</label>
          <input
            id="password"
            name="password"
            type="password"
            required
            minLength={8}
            maxLength={72}
            autoComplete="new-password"
          />
        </div>
        <ErrorText message={error} />
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Creating…' : 'Create account'}
        </button>
        <p className="caption" style={{ textAlign: 'center' }}>
          Already have an account? <Link href="/login">Log in</Link>
        </p>
      </form>
    </main>
  );
}

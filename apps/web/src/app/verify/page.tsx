'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { ErrorText } from '../../components/ui';
import { api, formText } from '../../lib/api';

/** Enter the 6-digit email code (PRD 9.1). */
export default function VerifyPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEmail(sessionStorage.getItem('fm_signup_email') ?? '');
  }, []);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = formText(new FormData(event.currentTarget), 'code').trim();
    setBusy(true);
    setError(null);
    const result = await api('/auth/verify-email', { body: { email, code } });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    sessionStorage.removeItem('fm_signup_email');
    router.replace('/onboarding');
  }

  async function resend() {
    const result = await api('/auth/resend-code', { body: { email } });
    setNotice(result.ok ? 'We sent a new code.' : result.message);
  }

  return (
    <main className="screen">
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <h1 className="h1">Check your email</h1>
        <p className="body muted">Enter the 6-digit code we sent{email ? ` to ${email}` : ''}.</p>
        {!email ? (
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
              }}
            />
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="code">Code</label>
          <input
            id="code"
            name="code"
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            required
            autoComplete="one-time-code"
            style={{ letterSpacing: 6, fontSize: 24 }}
          />
        </div>
        <ErrorText message={error} />
        {notice ? <p className="caption">{notice}</p> : null}
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Checking…' : 'Confirm'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => void resend()}>
          Send a new code
        </button>
      </form>
    </main>
  );
}

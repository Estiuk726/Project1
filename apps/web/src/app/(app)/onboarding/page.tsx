'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSession } from '../../../components/session';
import { ErrorText } from '../../../components/ui';
import { api } from '../../../lib/api';

interface Country {
  iso2: string;
  name: string;
}
interface Language {
  code: string;
  name: string;
}

/** PRD 7.1 screen 2: home country and languages. The photo arrives with S-04 storage. */
export default function OnboardingPage() {
  const router = useRouter();
  const { me, reload } = useSession();
  const [countries, setCountries] = useState<Country[]>([]);
  const [languages, setLanguages] = useState<Language[]>([]);
  const [country, setCountry] = useState(me.profile.homeCountry ?? '');
  const [chosen, setChosen] = useState<string[]>(me.profile.languages);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api<{ countries: Country[] }>('/reference/countries').then((r) => {
      if (r.ok) setCountries(r.data.countries);
    });
    void api<{ languages: Language[] }>('/reference/languages').then((r) => {
      if (r.ok) setLanguages(r.data.languages);
    });
  }, []);

  function toggle(code: string) {
    setChosen((current) =>
      current.includes(code) ? current.filter((c) => c !== code) : [...current, code],
    );
  }

  async function save() {
    setBusy(true);
    setError(null);
    const result = await api('/me', {
      method: 'PATCH',
      body: { homeCountry: country || null, languages: chosen },
    });
    setBusy(false);
    if (!result.ok) {
      setError(
        result.code === 'INVALID_INPUT'
          ? 'Choose your country and at least one language.'
          : result.message,
      );
      return;
    }
    await reload();
    router.replace('/trips');
  }

  return (
    <main className="screen stack">
      <h1 className="h1">Hi {me.profile.displayName}, a little about you</h1>
      <p className="body muted">
        Other travellers see your country and languages. Never your city.
      </p>
      <div className="field">
        <label htmlFor="country">Home country</label>
        <select
          id="country"
          value={country}
          onChange={(e) => {
            setCountry(e.target.value);
          }}
        >
          <option value="">Choose…</option>
          {countries.map((c) => (
            <option key={c.iso2} value={c.iso2}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <span className="caption">Languages you speak</span>
        <div className="pills">
          {languages.map((l) => (
            <button
              key={l.code}
              type="button"
              className="pill"
              aria-pressed={chosen.includes(l.code)}
              onClick={() => {
                toggle(l.code);
              }}
            >
              {l.name}
            </button>
          ))}
        </div>
      </div>
      <ErrorText message={error} />
      <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Continue'}
      </button>
    </main>
  );
}

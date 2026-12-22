'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSession } from '../../../components/session';
import { Avatar, ErrorText, TabBar } from '../../../components/ui';
import { api } from '../../../lib/api';

interface Language {
  code: string;
  name: string;
}
interface Blocked {
  userId: string;
  displayName: string;
}

/** Me tab: profile edit, blocked users, sessions (PRD 7.3, 9.1, 9.2). */
export default function MePage() {
  const router = useRouter();
  const { me, reload } = useSession();
  const [name, setName] = useState(me.profile.displayName);
  const [bio, setBio] = useState(me.profile.bio ?? '');
  const [languages, setLanguages] = useState<Language[]>([]);
  const [chosen, setChosen] = useState<string[]>(me.profile.languages);
  const [blocked, setBlocked] = useState<Blocked[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api<{ languages: Language[] }>('/reference/languages').then((r) => {
      if (r.ok) setLanguages(r.data.languages);
    });
    void api<{ blocked: Blocked[] }>('/blocks').then((r) => {
      if (r.ok) setBlocked(r.data.blocked);
    });
  }, []);

  async function save() {
    setError(null);
    setMessage(null);
    const result = await api('/me', {
      method: 'PATCH',
      body: { displayName: name, bio: bio.trim() || null, languages: chosen },
    });
    if (!result.ok) {
      setError(result.code === 'INVALID_INPUT' ? 'Check your name and languages.' : result.message);
      return;
    }
    await reload();
    setMessage('Saved.');
  }

  async function unblock(userId: string) {
    const result = await api(`/blocks/${userId}`, { method: 'DELETE' });
    if (result.ok) setBlocked((b) => b.filter((x) => x.userId !== userId));
  }

  async function logout() {
    await api('/auth/logout', { body: {} });
    router.replace('/');
  }

  async function logoutOthers() {
    const result = await api('/me/session/revoke-others', { body: {} });
    setMessage(result.ok ? 'Other devices are logged out.' : result.message);
  }

  return (
    <main className="screen stack">
      <div className="row">
        <Avatar name={me.profile.displayName} id={me.id} />
        <h1 className="h1">{me.profile.displayName}</h1>
      </div>
      <section className="card stack">
        <h2 className="title">Profile</h2>
        <div className="field">
          <label htmlFor="name">First name</label>
          <input
            id="name"
            value={name}
            maxLength={50}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="bio">Bio (optional)</label>
          <textarea
            id="bio"
            rows={3}
            maxLength={300}
            value={bio}
            onChange={(e) => {
              setBio(e.target.value);
            }}
          />
        </div>
        <span className="caption">Languages</span>
        <div className="pills">
          {languages.map((l) => (
            <button
              key={l.code}
              type="button"
              className="pill"
              style={{ background: chosen.includes(l.code) ? undefined : 'var(--chip-bg)' }}
              aria-pressed={chosen.includes(l.code)}
              onClick={() => {
                setChosen((c) =>
                  c.includes(l.code) ? c.filter((x) => x !== l.code) : [...c, l.code],
                );
              }}
            >
              {l.name}
            </button>
          ))}
        </div>
        <ErrorText message={error} />
        {message ? <p className="caption">{message}</p> : null}
        <button className="btn btn-primary" onClick={() => void save()}>
          Save
        </button>
      </section>

      <section className="card stack">
        <h2 className="title">Blocked travellers</h2>
        {blocked.length === 0 ? <p className="body muted">Nobody.</p> : null}
        {blocked.map((b) => (
          <div key={b.userId} className="spread">
            <span className="body">{b.displayName}</span>
            <button className="btn btn-ghost" onClick={() => void unblock(b.userId)}>
              Unblock
            </button>
          </div>
        ))}
      </section>

      <section className="card stack">
        <h2 className="title">Account</h2>
        <p className="caption" style={{ margin: 0 }}>
          {me.email} · only you see this
        </p>
        <button className="btn btn-tertiary" onClick={() => void logoutOthers()}>
          Log out other devices
        </button>
        <button className="btn btn-secondary" onClick={() => void logout()}>
          Log out
        </button>
      </section>
      <TabBar />
    </main>
  );
}

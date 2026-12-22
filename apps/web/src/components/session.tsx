'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import type { Me } from '../lib/types';

interface SessionValue {
  me: Me;
  reload: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession outside <SessionGate>');
  return value;
}

/**
 * Loads the signed-in user. Sends visitors without a session to /login, and users without the
 * minimum profile (PRD 7.1 screen 2) to /onboarding.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [me, setMe] = useState<Me | null>(null);

  const reload = useCallback(async () => {
    const result = await api<Me>('/me');
    if (!result.ok) {
      router.replace('/login');
      return;
    }
    setMe(result.data);
  }, [router]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!me) return;
    const needsProfile = me.profile.homeCountry === null || me.profile.languages.length === 0;
    if (needsProfile && path !== '/onboarding') router.replace('/onboarding');
  }, [me, path, router]);

  if (!me) {
    return (
      <main className="screen">
        <p className="caption">Loading…</p>
      </main>
    );
  }
  return <SessionContext.Provider value={{ me, reload }}>{children}</SessionContext.Provider>;
}

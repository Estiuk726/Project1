import type { AuthProvider, AuthSession } from '@flightmates/domain';
import { randomBytes, randomUUID } from 'node:crypto';

/** Every email code issued by the dev provider. */
export const DEV_EMAIL_CODE = '123456';
const ACCESS_TTL_MS = 10 * 60 * 1000;

interface DevAccount {
  id: string;
  password: string;
  verified: boolean;
}

interface DevSession {
  providerUserId: string;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: number;
  revoked: boolean;
}

interface DevStore {
  accounts: Map<string, DevAccount>;
  sessions: DevSession[];
}

// Kept on globalThis so every route bundle in `next dev` shares one store.
const globalStore = globalThis as typeof globalThis & { __flightmatesDevAuth?: DevStore };

/**
 * In-memory AuthProvider for local development and browser tests (AUTH_PROVIDER=dev). Accounts
 * live until the server restarts and every email code is 123456. The env schema refuses it in
 * production.
 */
export function createDevAuthProvider(): AuthProvider {
  globalStore.__flightmatesDevAuth ??= { accounts: new Map(), sessions: [] };
  const store = globalStore.__flightmatesDevAuth;
  const token = () => randomBytes(24).toString('base64url');

  function start(providerUserId: string): AuthSession {
    const session: DevSession = {
      providerUserId,
      accessToken: token(),
      refreshToken: token(),
      accessExpiresAt: Date.now() + ACCESS_TTL_MS,
      revoked: false,
    };
    store.sessions.push(session);
    return toAuthSession(session);
  }

  function toAuthSession(s: DevSession): AuthSession {
    return {
      providerUserId: s.providerUserId,
      accessToken: s.accessToken,
      refreshToken: s.refreshToken,
      expiresAt: new Date(s.accessExpiresAt),
    };
  }

  return {
    signUpWithPassword({ email, password }) {
      const existing = store.accounts.get(email);
      if (existing?.verified) return Promise.resolve({ status: 'already_registered' });
      const account = existing ?? { id: randomUUID(), password, verified: false };
      store.accounts.set(email, account);
      return Promise.resolve({ status: 'created', providerUserId: account.id });
    },
    verifyEmailCode({ email, code }) {
      const account = store.accounts.get(email);
      if (!account || code !== DEV_EMAIL_CODE) return Promise.resolve({ status: 'invalid_code' });
      account.verified = true;
      return Promise.resolve({ status: 'verified', session: start(account.id) });
    },
    resendEmailCode() {
      return Promise.resolve({ status: 'sent' });
    },
    signInWithPassword({ email, password }) {
      const account = store.accounts.get(email);
      if (account?.password !== password) {
        return Promise.resolve({ status: 'invalid_credentials' });
      }
      if (!account.verified) return Promise.resolve({ status: 'email_not_verified' });
      return Promise.resolve({ status: 'signed_in', session: start(account.id) });
    },
    checkAccessToken(accessToken) {
      const s = store.sessions.find((x) => x.accessToken === accessToken);
      if (!s || s.accessExpiresAt < Date.now()) return Promise.resolve({ status: 'invalid' });
      return Promise.resolve({ status: 'valid', providerUserId: s.providerUserId });
    },
    refreshSession(refreshToken) {
      const s = store.sessions.find((x) => x.refreshToken === refreshToken);
      if (!s || s.revoked) return Promise.resolve({ status: 'invalid' });
      s.accessToken = token();
      s.refreshToken = token();
      s.accessExpiresAt = Date.now() + ACCESS_TTL_MS;
      return Promise.resolve({ status: 'refreshed', session: toAuthSession(s) });
    },
    signOut(accessToken, scope) {
      const current = store.sessions.find((x) => x.accessToken === accessToken);
      if (!current) return Promise.resolve();
      for (const s of store.sessions) {
        if (s.providerUserId !== current.providerUserId) continue;
        if (scope === 'this_device' ? s === current : s !== current) {
          s.revoked = true;
          if (scope === 'this_device') s.accessExpiresAt = 0;
        }
      }
      return Promise.resolve();
    },
    deleteUser(providerUserId) {
      for (const [email, account] of store.accounts) {
        if (account.id === providerUserId) store.accounts.delete(email);
      }
      return Promise.resolve();
    },
  };
}
